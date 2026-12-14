/**
 * Sales reports (/api/pos/reports). Sales are grouped by their business day: the day the
 * cashier pressed Day Open, so everything sold until Close counts on that day, even after
 * midnight. Figures:
 *  - gross     = line totals before the bill discount
 *  - net sales = gross - discount (tips are not sales; they are shown on their own)
 *  - collected = what customers paid in, tips included, with cash change already given back
 */
import { POS } from '@biz/shared';
import { and, asc, between, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant } from '../../core/db';
import { badRequest } from '../../core/errors';
import { parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';
import { invoiceNo } from './pos.routes';

const { posSales, posSaleItems, posSalePayments, paymentTypes, branches, tenants, catalogItems, categories } = schema;

const cents = (n: number) => Math.round(n * 100) / 100;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-14');
const query = z.object({ from: day.optional(), to: day.optional(), branchId: z.uuid().optional() });

/** Most bills listed in the Sales Report; totals always cover every bill. */
const BILL_LIMIT = 500;

type Money = { bills: number; gross: number; discount: number; net: number; tips: number; collected: number; payments: Record<string, number> };
const emptyMoney = (): Money => ({ bills: 0, gross: 0, discount: 0, net: 0, tips: 0, collected: 0, payments: {} });

function rounded(m: Money): Money {
  const payments: Record<string, number> = {};
  for (const [k, v] of Object.entries(m.payments)) payments[k] = cents(v);
  return { bills: m.bills, gross: cents(m.gross), discount: cents(m.discount), net: cents(m.net), tips: cents(m.tips), collected: cents(m.collected), payments };
}

export async function salesReport(a: TenantUserContext, input: unknown) {
  const q = parse(query, input);
  return withTenant(a.tenantId, async (tx) => {
    const [{ today }] = await tx.select({ today: sql<string>`(now() at time zone ${tenants.timezone})::date::text` })
      .from(tenants).where(eq(tenants.id, a.tenantId));
    const from = q.from ?? q.to ?? today;
    const to = q.to ?? q.from ?? today;
    if (from > to) throw badRequest('The start date is after the end date.');

    // Only branches this user may see; a chosen branch must be one of them.
    const allowed = a.allBranches ? null : a.branches.map((b) => b.id);
    if (q.branchId && allowed && !allowed.includes(q.branchId)) throw badRequest('You do not have access to that branch.');
    const branchIds = q.branchId ? [q.branchId] : allowed;

    const sales = await tx
      .select({
        id: posSales.id, number: posSales.number, branchId: posSales.branchId, branchName: branches.name,
        cashierUserId: posSales.cashierUserId, cashierName: posSales.cashierName,
        businessDate: posSales.businessDate, createdAt: posSales.createdAt,
        subtotal: posSales.subtotal, discount: posSales.discountAmount, total: posSales.total, tip: posSales.tipAmount,
        tipStaffUserId: posSales.tipStaffUserId, tipStaffName: posSales.tipStaffName, changeDue: posSales.changeDue,
        paymentTypeName: posSales.paymentTypeName,
        hour: sql<number>`extract(hour from ${posSales.createdAt} at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'))::int`,
        localTime: sql<string>`to_char(${posSales.createdAt} at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'), 'HH12:MI AM')`,
      })
      .from(posSales)
      .innerJoin(branches, eq(branches.id, posSales.branchId))
      .innerJoin(tenants, eq(tenants.id, posSales.tenantId))
      .where(and(
        eq(posSales.tenantId, a.tenantId), eq(posSales.status, 'completed'),
        between(posSales.businessDate, from, to),
        branchIds ? (branchIds.length ? inArray(posSales.branchId, branchIds) : sql`false`) : undefined,
      ))
      .orderBy(asc(posSales.businessDate), asc(posSales.createdAt));

    const ids = sales.map((s) => s.id);
    const pays = ids.length
      ? await tx.select().from(posSalePayments).where(inArray(posSalePayments.saleId, ids)).orderBy(asc(posSalePayments.saleId), asc(posSalePayments.position))
      : [];
    const items = ids.length
      ? await tx.select({
        saleId: posSaleItems.saleId, itemId: posSaleItems.itemId, kind: posSaleItems.kind, name: posSaleItems.name,
        quantity: posSaleItems.quantity, lineTotal: posSaleItems.lineTotal, staffUserId: posSaleItems.staffUserId, staffName: posSaleItems.staffName,
        category: categories.name,
      })
        .from(posSaleItems)
        .leftJoin(catalogItems, eq(catalogItems.id, posSaleItems.itemId))
        .leftJoin(categories, eq(categories.id, catalogItems.categoryId))
        .where(inArray(posSaleItems.saleId, ids))
      : [];
    const types = await tx.select({ id: paymentTypes.id, name: paymentTypes.name }).from(paymentTypes)
      .where(and(eq(paymentTypes.tenantId, a.tenantId), isNull(paymentTypes.deletedAt), eq(paymentTypes.status, 'active')))
      .orderBy(asc(paymentTypes.sortOrder), asc(paymentTypes.name));

    // Money each bill brought in per payment type, with change given back taken off the cash.
    const paymentType = new Map(types.map((t) => [t.id, t.name]));
    const paidBy = new Map<string, Record<string, number>>();
    const changeLeft = new Map(sales.map((s) => [s.id, Number(s.changeDue ?? 0)]));
    for (const p of pays) {
      let amount = Number(p.amount);
      const left = changeLeft.get(p.saleId) ?? 0;
      if (p.method === 'cash' && left > 0) {
        const back = Math.min(amount, left);
        amount -= back;
        changeLeft.set(p.saleId, left - back);
      }
      if (!paymentType.has(p.paymentTypeId)) paymentType.set(p.paymentTypeId, p.paymentTypeName);
      const m = paidBy.get(p.saleId) ?? {};
      m[p.paymentTypeId] = (m[p.paymentTypeId] ?? 0) + amount;
      paidBy.set(p.saleId, m);
    }

    const add = (m: Money, s: (typeof sales)[number]) => {
      const gross = Number(s.subtotal), discount = Number(s.discount), tip = Number(s.tip);
      m.bills += 1; m.gross += gross; m.discount += discount; m.net += gross - discount; m.tips += tip; m.collected += Number(s.total);
      for (const [k, v] of Object.entries(paidBy.get(s.id) ?? {})) m.payments[k] = (m.payments[k] ?? 0) + v;
    };

    const totals = emptyMoney();
    const byDay = new Map<string, Money>();
    const byCashier = new Map<string, Money & { name: string; days: Set<string> }>();
    const byHour = new Map<number, { bills: number; net: number }>();
    for (const s of sales) {
      add(totals, s);
      const d = byDay.get(s.businessDate!) ?? emptyMoney();
      add(d, s); byDay.set(s.businessDate!, d);
      const c = byCashier.get(s.cashierUserId) ?? { ...emptyMoney(), name: s.cashierName, days: new Set<string>() };
      add(c, s); c.days.add(s.businessDate!); byCashier.set(s.cashierUserId, c);
      const h = byHour.get(s.hour) ?? { bills: 0, net: 0 };
      h.bills += 1; h.net += Number(s.subtotal) - Number(s.discount); byHour.set(s.hour, h);
    }

    // Staff: services and packages done (by the staff member chosen on the line) and tips given to them.
    type StaffRow = { userId: string; name: string; services: number; packages: number; products: number; bills: Set<string>; amount: number; tips: number };
    const staff = new Map<string, StaffRow>();
    const staffRow = (id: string, name: string) => {
      const r = staff.get(id) ?? { userId: id, name, services: 0, packages: 0, products: 0, bills: new Set<string>(), amount: 0, tips: 0 };
      staff.set(id, r);
      return r;
    };
    const group = <K extends string>(key: (i: (typeof items)[number]) => K | null) => {
      const m = new Map<K, { quantity: number; amount: number }>();
      for (const i of items) {
        const k = key(i);
        if (k === null) continue;
        const r = m.get(k) ?? { quantity: 0, amount: 0 };
        r.quantity += Number(i.quantity); r.amount += Number(i.lineTotal);
        m.set(k, r);
      }
      return m;
    };
    for (const i of items) {
      if (!i.staffUserId) continue;
      const r = staffRow(i.staffUserId, i.staffName ?? 'Staff');
      const qty = Number(i.quantity);
      if (i.kind === 'service') r.services += qty; else if (i.kind === 'package') r.packages += qty; else r.products += qty;
      r.bills.add(i.saleId);
      r.amount += Number(i.lineTotal);
    }
    for (const s of sales) {
      if (s.tipStaffUserId && Number(s.tip) > 0) staffRow(s.tipStaffUserId, s.tipStaffName ?? 'Staff').tips += Number(s.tip);
    }

    const sortByAmount = <T extends { amount: number }>(rows: T[]) => rows.sort((x, y) => y.amount - x.amount);
    const usedTypes = new Set(Object.keys(totals.payments));
    return {
      from, to, today, branchId: q.branchId ?? null,
      paymentTypes: [...paymentType.entries()].filter(([id]) => types.some((t) => t.id === id) || usedTypes.has(id)).map(([id, name]) => ({ id, name })),
      totals: { ...rounded(totals), averageBill: totals.bills ? cents(totals.net / totals.bills) : 0 },
      days: [...byDay.entries()].map(([date, m]) => ({ date, ...rounded(m) })),
      bills: sales.slice(-BILL_LIMIT).reverse().map((s) => ({
        id: s.id, invoiceNo: invoiceNo(s.number), businessDate: s.businessDate, createdAt: s.createdAt, time: s.localTime, branchName: s.branchName, cashierName: s.cashierName,
        paidBy: Object.keys(paidBy.get(s.id) ?? {}).map((k) => paymentType.get(k)).join(' + ') || s.paymentTypeName,
        discount: cents(Number(s.discount)), tip: cents(Number(s.tip)), total: cents(Number(s.total)),
      })),
      billsShown: Math.min(sales.length, BILL_LIMIT),
      staff: sortByAmount([...staff.values()].map((r) => ({ ...r, bills: r.bills.size, amount: cents(r.amount), tips: cents(r.tips) }))),
      cashiers: [...byCashier.entries()].map(([userId, c]) => ({ userId, name: c.name, days: c.days.size, ...rounded(c) })).sort((x, y) => y.net - x.net),
      byType: (['service', 'product', 'package'] as const).map((kind) => {
        const r = group((i) => (i.kind === kind ? kind : null)).get(kind);
        return { kind, quantity: r?.quantity ?? 0, amount: cents(r?.amount ?? 0) };
      }),
      byCategory: sortByAmount([...group((i) => i.category ?? 'No category').entries()].map(([name, r]) => ({ name, quantity: r.quantity, amount: cents(r.amount) }))),
      topItems: sortByAmount([...group((i) => `${i.kind}:${i.itemId}`).entries()].map(([key, r]) => {
        const it = items.find((i) => `${i.kind}:${i.itemId}` === key)!;
        return { name: it.name, kind: it.kind, quantity: r.quantity, amount: cents(r.amount) };
      })).slice(0, 10),
      byHour: [...byHour.entries()].sort(([x], [y]) => x - y).map(([hour, r]) => ({ hour, bills: r.bills, net: cents(r.net) })),
    };
  });
}

export default async function reportRoutes(app: FastifyInstance) {
  app.get('/sales', { preHandler: [requirePermission(POS.reports)] }, async (req) => salesReport(userCtx(req), req.query));
}
