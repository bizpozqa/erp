/**
 * Sales reports (/api/pos/reports). Sales are grouped by their business day: the day the
 * cashier pressed Day Open, so everything sold until Close counts on that day, even after
 * midnight. Figures:
 *  - gross     = line totals before the bill discount
 *  - net sales = gross - discount (tips are not sales; they are shown on their own)
 *  - collected = what customers paid in, tips included, with cash change already given back
 */
import { POS } from '@biz/shared';
import { and, asc, between, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant } from '../../core/db';
import { badRequest } from '../../core/errors';
import { parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';
import { invoiceNo } from './pos.routes';

const { posSales, posSaleItems, posSalePayments, posShifts, cashBookEntries, paymentTypes, branches, tenants, catalogItems, categories } = schema;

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
        commission: posSaleItems.commissionAmount, category: categories.name,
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

    // Staff: services and packages done (by the staff member chosen on the line), the commission
    // earned on them (worked out when the bill was made) and tips given to them.
    type StaffRow = { userId: string; name: string; services: number; packages: number; products: number; bills: Set<string>; amount: number; commission: number; tips: number };
    const staff = new Map<string, StaffRow>();
    const staffRow = (id: string, name: string) => {
      const r = staff.get(id) ?? { userId: id, name, services: 0, packages: 0, products: 0, bills: new Set<string>(), amount: 0, commission: 0, tips: 0 };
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
      r.commission += Number(i.commission ?? 0);
    }
    for (const s of sales) {
      if (s.tipStaffUserId && Number(s.tip) > 0) staffRow(s.tipStaffUserId, s.tipStaffName ?? 'Staff').tips += Number(s.tip);
    }

    // Daily Report: services and packages sold per business day (all lines, with or without staff).
    const saleDay = new Map(sales.map((s) => [s.id, s.businessDate!]));
    const dayCounts = new Map<string, { services: number; packages: number }>();
    for (const i of items) {
      if (i.kind !== 'service' && i.kind !== 'package') continue;
      const d = saleDay.get(i.saleId);
      if (!d) continue;
      const c = dayCounts.get(d) ?? { services: 0, packages: 0 };
      if (i.kind === 'service') c.services += Number(i.quantity); else c.packages += Number(i.quantity);
      dayCounts.set(d, c);
    }

    const sortByAmount = <T extends { amount: number }>(rows: T[]) => rows.sort((x, y) => y.amount - x.amount);
    const usedTypes = new Set(Object.keys(totals.payments));
    return {
      from, to, today, branchId: q.branchId ?? null,
      paymentTypes: [...paymentType.entries()].filter(([id]) => types.some((t) => t.id === id) || usedTypes.has(id)).map(([id, name]) => ({ id, name })),
      totals: { ...rounded(totals), averageBill: totals.bills ? cents(totals.net / totals.bills) : 0 },
      days: [...byDay.entries()].map(([date, m]) => ({ date, ...rounded(m), services: dayCounts.get(date)?.services ?? 0, packages: dayCounts.get(date)?.packages ?? 0 })),
      bills: sales.slice(-BILL_LIMIT).reverse().map((s) => ({
        id: s.id, invoiceNo: invoiceNo(s.number), businessDate: s.businessDate, createdAt: s.createdAt, time: s.localTime, branchName: s.branchName, cashierName: s.cashierName,
        paidBy: Object.keys(paidBy.get(s.id) ?? {}).map((k) => paymentType.get(k)).join(' + ') || s.paymentTypeName,
        discount: cents(Number(s.discount)), tip: cents(Number(s.tip)), total: cents(Number(s.total)),
      })),
      billsShown: Math.min(sales.length, BILL_LIMIT),
      staff: sortByAmount([...staff.values()].map((r) => ({ ...r, bills: r.bills.size, amount: cents(r.amount), commission: cents(r.commission), tips: cents(r.tips) }))),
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

const commissionQuery = query.extend({ staffId: z.uuid().optional() });

/**
 * Staff commission: every service line done by a staff member in the chosen days, with its
 * value, share of the bill discount, net value, the tip given to that staff member on the
 * invoice, how the bill was paid and the commission earned (worked out when the bill was made).
 */
export async function commissionReport(a: TenantUserContext, input: unknown) {
  const q = parse(commissionQuery, input);
  return withTenant(a.tenantId, async (tx) => {
    const [{ today }] = await tx.select({ today: sql<string>`(now() at time zone ${tenants.timezone})::date::text` })
      .from(tenants).where(eq(tenants.id, a.tenantId));
    const from = q.from ?? q.to ?? today;
    const to = q.to ?? q.from ?? today;
    if (from > to) throw badRequest('The start date is after the end date.');
    const allowed = a.allBranches ? null : a.branches.map((b) => b.id);
    if (q.branchId && allowed && !allowed.includes(q.branchId)) throw badRequest('You do not have access to that branch.');
    const branchIds = q.branchId ? [q.branchId] : allowed;

    const inRange = and(
      eq(posSales.tenantId, a.tenantId), eq(posSales.status, 'completed'), between(posSales.businessDate, from, to),
      branchIds ? (branchIds.length ? inArray(posSales.branchId, branchIds) : sql`false`) : undefined,
      eq(posSaleItems.kind, 'service'), sql`${posSaleItems.staffUserId} is not null`,
    );
    const lines = await tx
      .select({
        lineId: posSaleItems.id, saleId: posSales.id, number: posSales.number, businessDate: posSales.businessDate, createdAt: posSales.createdAt,
        time: sql<string>`to_char(${posSales.createdAt} at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'), 'HH12:MI AM')`,
        branchName: branches.name, paymentTypeName: posSales.paymentTypeName,
        tip: posSales.tipAmount, tipStaffUserId: posSales.tipStaffUserId,
        service: posSaleItems.name, quantity: posSaleItems.quantity, value: posSaleItems.lineTotal,
        discount: posSaleItems.discountAmount, net: posSaleItems.netAmount,
        staffUserId: posSaleItems.staffUserId, staffName: posSaleItems.staffName,
        commissionType: posSaleItems.commissionType, commissionRate: posSaleItems.commissionRate, commission: posSaleItems.commissionAmount,
      })
      .from(posSaleItems)
      .innerJoin(posSales, eq(posSales.id, posSaleItems.saleId))
      .innerJoin(branches, eq(branches.id, posSales.branchId))
      .innerJoin(tenants, eq(tenants.id, posSales.tenantId))
      .where(inRange)
      .orderBy(asc(posSales.businessDate), asc(posSales.createdAt), asc(posSaleItems.position));

    // Staff to pick from: everyone who did a service in these days.
    const staffNames = new Map<string, string>();
    for (const l of lines) staffNames.set(l.staffUserId!, l.staffName ?? 'Staff');
    const chosen = q.staffId ? lines.filter((l) => l.staffUserId === q.staffId) : lines;

    // A tip given to a staff member is shown once, on their first service line of that invoice.
    const tipShown = new Set<string>();
    type Sum = { services: number; value: number; discount: number; net: number; tips: number; commission: number };
    const zero = (): Sum => ({ services: 0, value: 0, discount: 0, net: 0, tips: 0, commission: 0 });
    const totals = zero();
    const perStaff = new Map<string, Sum>();
    const rows = chosen.map((l) => {
      const key = `${l.saleId}:${l.staffUserId}`;
      const tip = l.tipStaffUserId === l.staffUserId && !tipShown.has(key) ? Number(l.tip) : 0;
      tipShown.add(key);
      const value = Number(l.value), discount = Number(l.discount), net = l.net === null ? value - discount : Number(l.net), commission = Number(l.commission);
      for (const m of [totals, perStaff.get(l.staffUserId!) ?? (perStaff.set(l.staffUserId!, zero()).get(l.staffUserId!)!)]) {
        m.services += Number(l.quantity); m.value += value; m.discount += discount; m.net += net; m.tips += tip; m.commission += commission;
      }
      return {
        id: l.lineId, saleId: l.saleId, invoiceNo: invoiceNo(l.number), businessDate: l.businessDate, time: l.time, branchName: l.branchName,
        service: l.service, quantity: Number(l.quantity), staffUserId: l.staffUserId, staffName: l.staffName,
        value: cents(value), discount: cents(discount), net: cents(net), tip: cents(tip), paidBy: l.paymentTypeName,
        commissionType: l.commissionType, commissionRate: l.commissionRate === null ? null : Number(l.commissionRate), commission: cents(commission),
      };
    });
    const round = (m: Sum) => ({ services: m.services, value: cents(m.value), discount: cents(m.discount), net: cents(m.net), tips: cents(m.tips), commission: cents(m.commission) });
    return {
      from, to, today, branchId: q.branchId ?? null, staffId: q.staffId ?? null,
      staffOptions: [...staffNames.entries()].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name)),
      totals: round(totals),
      staff: [...perStaff.entries()].map(([id, m]) => ({ id, name: staffNames.get(id)!, ...round(m) })).sort((x, y) => y.commission - x.commission),
      rows: rows.reverse(),
    };
  });
}

/**
 * Sales analysis for the phone dashboard. Works on sale lines so it can be narrowed to one staff
 * member: a line's sale is its value after its share of the bill discount (tips not included).
 * Gives the total, bills, commission, sales per business day and per hour (12 AM to 11 PM,
 * branch time) and the top items.
 */
export async function analysisReport(a: TenantUserContext, input: unknown) {
  const q = parse(commissionQuery, input);
  return withTenant(a.tenantId, async (tx) => {
    const [{ today }] = await tx.select({ today: sql<string>`(now() at time zone ${tenants.timezone})::date::text` })
      .from(tenants).where(eq(tenants.id, a.tenantId));
    const from = q.from ?? q.to ?? today;
    const to = q.to ?? q.from ?? today;
    if (from > to) throw badRequest('The start date is after the end date.');
    const allowed = a.allBranches ? null : a.branches.map((b) => b.id);
    if (q.branchId && allowed && !allowed.includes(q.branchId)) throw badRequest('You do not have access to that branch.');
    const branchIds = q.branchId ? [q.branchId] : allowed;
    const branchFilter = branchIds ? (branchIds.length ? inArray(posSales.branchId, branchIds) : sql`false`) : undefined;

    const lines = await tx
      .select({
        saleId: posSales.id, businessDate: posSales.businessDate,
        hour: sql<number>`extract(hour from ${posSales.createdAt} at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'))::int`,
        itemId: posSaleItems.itemId, kind: posSaleItems.kind, name: posSaleItems.name, quantity: posSaleItems.quantity,
        net: sql<string>`coalesce(${posSaleItems.netAmount}, ${posSaleItems.lineTotal} - ${posSaleItems.discountAmount})`,
        commission: posSaleItems.commissionAmount,
      })
      .from(posSaleItems)
      .innerJoin(posSales, eq(posSales.id, posSaleItems.saleId))
      .innerJoin(branches, eq(branches.id, posSales.branchId))
      .innerJoin(tenants, eq(tenants.id, posSales.tenantId))
      .where(and(
        eq(posSales.tenantId, a.tenantId), eq(posSales.status, 'completed'), between(posSales.businessDate, from, to), branchFilter,
        q.staffId ? eq(posSaleItems.staffUserId, q.staffId) : undefined,
      ));

    // Staff to pick from: everyone who has been chosen on a sale line in these branches.
    const staffOptions = await tx.selectDistinct({ id: posSaleItems.staffUserId, name: posSaleItems.staffName })
      .from(posSaleItems).innerJoin(posSales, eq(posSales.id, posSaleItems.saleId))
      .where(and(eq(posSales.tenantId, a.tenantId), branchFilter, sql`${posSaleItems.staffUserId} is not null`));

    const bills = new Set<string>();
    let total = 0, commission = 0;
    const days = new Map<string, number>();
    const hours = Array.from({ length: 24 }, () => 0);
    const items = new Map<string, { name: string; kind: string; quantity: number; amount: number }>();
    for (const l of lines) {
      const net = Number(l.net);
      bills.add(l.saleId); total += net; commission += Number(l.commission);
      days.set(l.businessDate!, (days.get(l.businessDate!) ?? 0) + net);
      hours[l.hour] += net;
      const key = `${l.kind}:${l.itemId}`;
      const it = items.get(key) ?? { name: l.name, kind: l.kind, quantity: 0, amount: 0 };
      it.quantity += Number(l.quantity); it.amount += net; items.set(key, it);
    }
    // Every day in the range, oldest first, so days without sales show too.
    const byDay: { date: string; amount: number }[] = [];
    for (let d = from; d <= to && byDay.length < 92; ) {
      byDay.push({ date: d, amount: cents(days.get(d) ?? 0) });
      const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10);
    }
    return {
      from, to, today, branchId: q.branchId ?? null, staffId: q.staffId ?? null,
      staffOptions: [...new Map(staffOptions.map((s) => [s.id!, { id: s.id!, name: s.name ?? 'Staff' }])).values()].sort((x, y) => x.name.localeCompare(y.name)),
      totals: { sales: cents(total), bills: bills.size, averageBill: bills.size ? cents(total / bills.size) : 0, commission: cents(commission) },
      byDay,
      byHour: hours.map((amount, hour) => ({ hour, amount: cents(amount) })),
      topItems: [...items.values()].sort((x, y) => y.amount - x.amount).slice(0, 5).map((i) => ({ ...i, amount: cents(i.amount) })),
    };
  });
}

/**
 * Business Day report: the net profit of each business day.
 *   net profit = sales after discount, without tips - staff commission - expenses
 * Expenses are the Cash Book "Reduce" entries marked as an expense. Tips and other cash taken
 * out (a bank deposit) are listed with the day but do not change its profit. A day with an
 * expense and no sales is listed too.
 */
export async function businessDayReport(a: TenantUserContext, input: unknown) {
  const q = parse(query, input);
  return withTenant(a.tenantId, async (tx) => {
    const [{ today }] = await tx.select({ today: sql<string>`(now() at time zone ${tenants.timezone})::date::text` })
      .from(tenants).where(eq(tenants.id, a.tenantId));
    const from = q.from ?? q.to ?? today;
    const to = q.to ?? q.from ?? today;
    if (from > to) throw badRequest('The start date is after the end date.');
    const allowed = a.allBranches ? null : a.branches.map((b) => b.id);
    if (q.branchId && allowed && !allowed.includes(q.branchId)) throw badRequest('You do not have access to that branch.');
    const branchIds = q.branchId ? [q.branchId] : allowed;
    const saleFilter = and(
      eq(posSales.tenantId, a.tenantId), eq(posSales.status, 'completed'), between(posSales.businessDate, from, to),
      branchIds ? (branchIds.length ? inArray(posSales.branchId, branchIds) : sql`false`) : undefined,
    );

    const sales = await tx
      .select({
        date: posSales.businessDate, bills: sql<number>`count(*)::int`,
        sales: sql<string>`sum(${posSales.subtotal} - ${posSales.discountAmount})`, tips: sql<string>`sum(${posSales.tipAmount})`,
      })
      .from(posSales).where(saleFilter).groupBy(posSales.businessDate);
    const commission = await tx
      .select({
        date: posSales.businessDate, userId: posSaleItems.staffUserId, name: sql<string>`coalesce(max(${posSaleItems.staffName}), 'Staff')`,
        services: sql<string>`sum(${posSaleItems.quantity})`,
        value: sql<string>`sum(coalesce(${posSaleItems.netAmount}, ${posSaleItems.lineTotal} - ${posSaleItems.discountAmount}))`,
        commission: sql<string>`sum(${posSaleItems.commissionAmount})`,
      })
      .from(posSaleItems).innerJoin(posSales, eq(posSales.id, posSaleItems.saleId))
      .where(and(saleFilter, sql`${posSaleItems.commissionAmount} > 0`))
      .groupBy(posSales.businessDate, posSaleItems.staffUserId);
    const entries = await tx
      .select({ id: cashBookEntries.id, date: cashBookEntries.businessDate, paidTo: cashBookEntries.paidTo, reason: cashBookEntries.reason, amount: cashBookEntries.amount, isExpense: cashBookEntries.isExpense })
      .from(cashBookEntries)
      .where(and(
        eq(cashBookEntries.tenantId, a.tenantId), eq(cashBookEntries.type, 'reduce'), between(cashBookEntries.businessDate, from, to),
        branchIds ? (branchIds.length ? inArray(cashBookEntries.branchId, branchIds) : sql`false`) : undefined,
      ))
      .orderBy(asc(cashBookEntries.createdAt));

    type Entry = { id: string; paidTo: string; reason: string; amount: number };
    type Day = {
      date: string; bills: number; sales: number; tips: number; commission: number; expenses: number; netProfit: number;
      staff: { name: string; services: number; value: number; commission: number }[]; expenseList: Entry[]; notExpenses: Entry[];
    };
    const byDate = new Map<string, Day>();
    const dayOf = (date: string) => {
      const d = byDate.get(date) ?? { date, bills: 0, sales: 0, tips: 0, commission: 0, expenses: 0, netProfit: 0, staff: [], expenseList: [], notExpenses: [] };
      byDate.set(date, d);
      return d;
    };
    for (const s of sales) Object.assign(dayOf(s.date!), { bills: s.bills, sales: Number(s.sales), tips: Number(s.tips) });
    for (const c of commission) {
      const d = dayOf(c.date!);
      d.commission += Number(c.commission);
      d.staff.push({ name: c.name, services: Number(c.services), value: cents(Number(c.value)), commission: cents(Number(c.commission)) });
    }
    for (const { date, isExpense, ...e } of entries) {
      const row = { ...e, amount: Number(e.amount) };
      if (isExpense) {
        const d = dayOf(date);
        d.expenses += row.amount;
        d.expenseList.push(row);
      } else {
        dayOf(date).notExpenses.push(row);
      }
    }
    const figures = (m: { bills: number; sales: number; tips: number; commission: number; expenses: number }) => ({
      bills: m.bills, sales: cents(m.sales), tips: cents(m.tips), commission: cents(m.commission), expenses: cents(m.expenses),
      netProfit: cents(m.sales - m.commission - m.expenses),
    });
    // A day with only a bank deposit has nothing to report.
    const days = [...byDate.values()].filter((d) => d.bills || d.expenses).sort((x, y) => y.date.localeCompare(x.date));
    const total = { bills: 0, sales: 0, tips: 0, commission: 0, expenses: 0 };
    for (const d of days) for (const k of ['bills', 'sales', 'tips', 'commission', 'expenses'] as const) total[k] += d[k];
    return {
      from, to, today, branchId: q.branchId ?? null,
      totals: figures(total),
      days: days.map((d) => ({ ...d, ...figures(d), staff: d.staff.sort((x, y) => y.commission - x.commission) })),
    };
  });
}

const shiftQuery = z.object({
  status: z.enum(['open', 'closed']).default('open'),
  from: day.optional(), to: day.optional(), branchId: z.uuid().optional(), userId: z.uuid().optional(),
});

/**
 * Cashier shifts (Day Open to Close) with the invoice value billed and the staff commission
 * earned in each. Open shifts: all of them (or by business day when dates are given). Closed shifts: by business day (default today),
 * branch and cashier.
 */
export async function shiftReport(a: TenantUserContext, input: unknown) {
  const q = parse(shiftQuery, input);
  return withTenant(a.tenantId, async (tx) => {
    const [{ today }] = await tx.select({ today: sql<string>`(now() at time zone ${tenants.timezone})::date::text` })
      .from(tenants).where(eq(tenants.id, a.tenantId));
    const from = q.from ?? q.to ?? today;
    const to = q.to ?? q.from ?? today;
    if (from > to) throw badRequest('The start date is after the end date.');
    const allowed = a.allBranches ? null : a.branches.map((b) => b.id);
    if (q.branchId && allowed && !allowed.includes(q.branchId)) throw badRequest('You do not have access to that branch.');
    const branchIds = q.branchId ? [q.branchId] : allowed;
    const branchFilter = branchIds ? (branchIds.length ? inArray(posShifts.branchId, branchIds) : sql`false`) : undefined;
    const tz = sql`coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC')`;
    // Only cashiers: users whose role needs a shift (never the owner). Hides shifts others opened before shifts became cashier-only.
    const cashierOnly = sql`exists (select 1 from user_roles ur join role_permissions rp on rp.role_id = ur.role_id
      where ur.user_id = ${posShifts.userId} and rp.permission_key = ${POS.shift})
      and not exists (select 1 from users u where u.id = ${posShifts.userId} and u.is_owner)`;

    // Open shifts: all of them, or only those opened on the given business days when dates are passed.
    const where = q.status === 'open'
      ? and(eq(posShifts.tenantId, a.tenantId), isNull(posShifts.closedAt), branchFilter, cashierOnly,
        q.from || q.to ? between(posShifts.businessDate, from, to) : undefined)
      : and(eq(posShifts.tenantId, a.tenantId), sql`${posShifts.closedAt} is not null`, between(posShifts.businessDate, from, to), branchFilter, cashierOnly,
        q.userId ? eq(posShifts.userId, q.userId) : undefined);

    const rows = await tx
      .select({
        id: posShifts.id, userId: posShifts.userId, cashierName: posShifts.userName, branchId: posShifts.branchId, branchName: branches.name,
        businessDate: posShifts.businessDate, openedAt: posShifts.openedAt, closedAt: posShifts.closedAt,
        opened: sql<string>`to_char(${posShifts.openedAt} at time zone ${tz}, 'YYYY-MM-DD HH12:MI AM')`,
        closed: sql<string | null>`to_char(${posShifts.closedAt} at time zone ${tz}, 'YYYY-MM-DD HH12:MI AM')`,
        bills: sql<number>`(select count(*)::int from pos_sales s where s.shift_id = ${posShifts.id} and s.status = 'completed')`,
        invoiceValue: sql<string>`(select coalesce(sum(s.total), 0) from pos_sales s where s.shift_id = ${posShifts.id} and s.status = 'completed')`,
        commission: sql<string>`(select coalesce(sum(li.commission_amount), 0) from pos_sale_items li join pos_sales s on s.id = li.sale_id where s.shift_id = ${posShifts.id} and s.status = 'completed')`,
      })
      .from(posShifts)
      .innerJoin(branches, eq(branches.id, posShifts.branchId))
      .innerJoin(tenants, eq(tenants.id, posShifts.tenantId))
      .where(where)
      .orderBy(desc(posShifts.openedAt));

    // Cashiers to pick from: everyone who has had a shift in the branches this user can see.
    const cashiers = await tx.selectDistinct({ id: posShifts.userId, name: posShifts.userName }).from(posShifts)
      .where(and(eq(posShifts.tenantId, a.tenantId), branchFilter, cashierOnly)).orderBy(asc(posShifts.userName));

    const shifts = rows.map((r) => ({
      ...r, status: r.closedAt ? 'closed' : 'open', invoiceValue: cents(Number(r.invoiceValue)), commission: cents(Number(r.commission)),
    }));
    return {
      status: q.status, from, to, today, branchId: q.branchId ?? null, userId: q.userId ?? null,
      cashiers: [...new Map(cashiers.map((c) => [c.id, c])).values()],
      totals: {
        shifts: shifts.length, bills: shifts.reduce((n, x) => n + x.bills, 0),
        invoiceValue: cents(shifts.reduce((n, x) => n + x.invoiceValue, 0)), commission: cents(shifts.reduce((n, x) => n + x.commission, 0)),
      },
      shifts,
    };
  });
}

/**
 * Canceled invoices, by the day they were canceled (branch time), newest first. They are not part
 * of any other report.
 */
export async function canceledReport(a: TenantUserContext, input: unknown) {
  const q = parse(query, input);
  return withTenant(a.tenantId, async (tx) => {
    const [{ today }] = await tx.select({ today: sql<string>`(now() at time zone ${tenants.timezone})::date::text` })
      .from(tenants).where(eq(tenants.id, a.tenantId));
    const from = q.from ?? q.to ?? today;
    const to = q.to ?? q.from ?? today;
    if (from > to) throw badRequest('The start date is after the end date.');
    const allowed = a.allBranches ? null : a.branches.map((b) => b.id);
    if (q.branchId && allowed && !allowed.includes(q.branchId)) throw badRequest('You do not have access to that branch.');
    const branchIds = q.branchId ? [q.branchId] : allowed;
    const canceledLocal = sql`(${posSales.canceledAt} at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'))`;

    const rows = await tx
      .select({
        id: posSales.id, number: posSales.number, businessDate: posSales.businessDate, branchName: branches.name, cashierName: posSales.cashierName,
        customerName: posSales.customerName, paidBy: posSales.paymentTypeName, total: posSales.total,
        canceledAt: sql<string>`to_char(${canceledLocal}, 'YYYY-MM-DD HH12:MI AM')`,
        canceledBy: posSales.canceledByName, reason: posSales.cancelReason,
      })
      .from(posSales)
      .innerJoin(branches, eq(branches.id, posSales.branchId))
      .innerJoin(tenants, eq(tenants.id, posSales.tenantId))
      .where(and(
        eq(posSales.tenantId, a.tenantId), eq(posSales.status, 'canceled'),
        sql`${canceledLocal}::date between ${from}::date and ${to}::date`,
        branchIds ? (branchIds.length ? inArray(posSales.branchId, branchIds) : sql`false`) : undefined,
      ))
      .orderBy(desc(posSales.canceledAt));
    const invoices = rows.map(({ number, ...r }) => ({ ...r, invoiceNo: invoiceNo(number), total: Number(r.total) }));
    return { from, to, today, branchId: q.branchId ?? null, totals: { invoices: invoices.length, value: cents(invoices.reduce((n, x) => n + x.total, 0)) }, invoices };
  });
}

export default async function reportRoutes(app: FastifyInstance) {
  app.get('/canceled', { preHandler: [requirePermission(POS.reports)] }, async (req) => canceledReport(userCtx(req), req.query));
  app.get('/shifts', { preHandler: [requirePermission(POS.reports)] }, async (req) => shiftReport(userCtx(req), req.query));
  app.get('/sales', { preHandler: [requirePermission(POS.reports)] }, async (req) => salesReport(userCtx(req), req.query));
  app.get('/commission', { preHandler: [requirePermission(POS.reports)] }, async (req) => commissionReport(userCtx(req), req.query));
  app.get('/analysis', { preHandler: [requirePermission(POS.reports)] }, async (req) => analysisReport(userCtx(req), req.query));
  app.get('/business-day', { preHandler: [requirePermission(POS.reports)] }, async (req) => businessDayReport(userCtx(req), req.query));
}
