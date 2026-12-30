/**
 * Cash Book (/api/pos/cashbook): the cash drawer of one branch for one business day.
 *   Daily Closing = Daily Opening + cash sales + cash added - cash reduced
 * The opening is typed in by hand. Cash sales are the cash part of each POS bill of that
 * business day, with change given back already taken off. Add / Reduce entries record who the
 * money was paid to, why, and how much.
 */
import { POS } from '@biz/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant, type Tx } from '../../core/db';
import { badRequest, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';
import { invoiceNo } from './pos.routes';

const { posSales, posSalePayments, cashBookDays, cashBookEntries, branches, tenants } = schema;

const cents = (n: number) => Math.round(n * 100) / 100;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-17');
const money = z.coerce.number().finite().min(0, 'Amount cannot be negative').max(100_000_000);

const viewQuery = z.object({ date: day.optional(), branchId: z.uuid().optional() });
const openingBody = z.object({ date: day, branchId: z.uuid(), amount: money });
const entryBody = z.object({
  date: day,
  branchId: z.uuid(),
  type: z.enum(['add', 'reduce']),
  paidTo: z.string().trim().min(1, 'Enter who it was paid to').max(120),
  reason: z.string().trim().min(1, 'Enter the reason for the payment').max(300),
  amount: money.refine((v) => v > 0, 'Enter an amount above 0'),
  /** Only for 'reduce': false = cash that is not a cost, such as a bank deposit. */
  isExpense: z.boolean().default(true),
});

const prevDay = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
};

/** The branch to show: the one asked for, else the active branch, else the user's first. */
function pickBranch(a: TenantUserContext, wanted?: string) {
  const id = wanted ?? a.activeBranchId ?? a.branches[0]?.id;
  if (!id) throw badRequest('Choose a branch first.');
  if (!a.allBranches && !a.branches.some((b) => b.id === id)) throw badRequest('You do not have access to that branch.');
  return id;
}

async function branchToday(tx: Tx, a: TenantUserContext, branchId: string) {
  const [b] = await tx
    .select({ name: branches.name, today: sql<string>`(now() at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'))::date::text` })
    .from(branches).innerJoin(tenants, eq(tenants.id, branches.tenantId))
    .where(and(eq(branches.tenantId, a.tenantId), eq(branches.id, branchId)));
  if (!b) throw notFound('Branch not found.');
  return b;
}

type Row = { id: string; kind: 'sale' | 'add' | 'reduce'; at: string; time: string; title: string; detail: string; by: string | null; amount: number; isExpense?: boolean };

/** Everything in the book for one branch and day, in time order. */
async function dayBook(tx: Tx, a: TenantUserContext, branchId: string, date: string) {
  const localTime = (col: unknown) => sql<string>`to_char(${col} at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'), 'HH12:MI AM')`;

  const [opening] = await tx.select().from(cashBookDays)
    .where(and(eq(cashBookDays.tenantId, a.tenantId), eq(cashBookDays.branchId, branchId), eq(cashBookDays.businessDate, date)));

  const sales = await tx
    .select({ id: posSales.id, number: posSales.number, cashierName: posSales.cashierName, changeDue: posSales.changeDue, customerName: posSales.customerName, createdAt: posSales.createdAt, time: localTime(posSales.createdAt) })
    .from(posSales)
    .innerJoin(branches, eq(branches.id, posSales.branchId))
    .innerJoin(tenants, eq(tenants.id, posSales.tenantId))
    .where(and(eq(posSales.tenantId, a.tenantId), eq(posSales.branchId, branchId), eq(posSales.businessDate, date), eq(posSales.status, 'completed')))
    .orderBy(asc(posSales.createdAt));
  const pays = sales.length
    ? await tx.select({ saleId: posSalePayments.saleId, amount: posSalePayments.amount })
      .from(posSalePayments).where(and(inArray(posSalePayments.saleId, sales.map((s) => s.id)), eq(posSalePayments.method, 'cash')))
    : [];
  const cashBy = new Map<string, number>();
  for (const p of pays) cashBy.set(p.saleId, (cashBy.get(p.saleId) ?? 0) + Number(p.amount));

  const entries = await tx
    .select({ id: cashBookEntries.id, type: cashBookEntries.type, paidTo: cashBookEntries.paidTo, reason: cashBookEntries.reason, amount: cashBookEntries.amount, isExpense: cashBookEntries.isExpense, by: cashBookEntries.createdByName, createdAt: cashBookEntries.createdAt, time: localTime(cashBookEntries.createdAt) })
    .from(cashBookEntries)
    .innerJoin(branches, eq(branches.id, cashBookEntries.branchId))
    .innerJoin(tenants, eq(tenants.id, cashBookEntries.tenantId))
    .where(and(eq(cashBookEntries.tenantId, a.tenantId), eq(cashBookEntries.branchId, branchId), eq(cashBookEntries.businessDate, date)))
    .orderBy(asc(cashBookEntries.createdAt));

  const rows: Row[] = [];
  for (const s of sales) {
    // Cash taken minus the change handed back; bills paid fully by card bring no cash.
    const cash = cents((cashBy.get(s.id) ?? 0) - Number(s.changeDue ?? 0));
    if (cash <= 0) continue;
    rows.push({ id: s.id, kind: 'sale', at: new Date(s.createdAt).toISOString(), time: s.time, title: `Cash sale ${invoiceNo(s.number)}`, detail: s.customerName ? `Customer: ${s.customerName}` : 'Walk-in customer', by: s.cashierName, amount: cash });
  }
  for (const e of entries) {
    rows.push({ id: e.id, kind: e.type === 'reduce' ? 'reduce' : 'add', at: new Date(e.createdAt).toISOString(), time: e.time, title: e.paidTo, detail: e.reason, by: e.by, amount: Number(e.amount), ...(e.type === 'reduce' ? { isExpense: e.isExpense } : {}) });
  }
  rows.sort((x, y) => x.at.localeCompare(y.at));

  const openingAmount = opening ? Number(opening.openingAmount) : 0;
  const sum = (k: Row['kind']) => cents(rows.filter((r) => r.kind === k).reduce((n, r) => n + r.amount, 0));
  const totals = { opening: openingAmount, cashSales: sum('sale'), added: sum('add'), reduced: sum('reduce'), closing: 0, cashBills: rows.filter((r) => r.kind === 'sale').length };
  totals.closing = cents(totals.opening + totals.cashSales + totals.added - totals.reduced);

  // Running balance after each line, starting from the opening.
  let bal = openingAmount;
  const lines = rows.map((r) => {
    bal = cents(bal + (r.kind === 'reduce' ? -r.amount : r.amount));
    return { ...r, balance: bal };
  });
  return {
    opening: opening ? { amount: openingAmount, set: true, by: opening.updatedByName, at: opening.updatedAt } : { amount: 0, set: false, by: null, at: null },
    lines,
    totals,
  };
}

export async function cashBook(a: TenantUserContext, input: unknown) {
  const q = parse(viewQuery, input);
  const branchId = pickBranch(a, q.branchId);
  return withTenant(a.tenantId, async (tx) => {
    const b = await branchToday(tx, a, branchId);
    const date = q.date ?? b.today;
    if (date > b.today) throw badRequest('That day has not started yet.');
    const book = await dayBook(tx, a, branchId, date);
    const yesterday = await dayBook(tx, a, branchId, prevDay(date));
    const hadYesterday = yesterday.opening.set || yesterday.lines.length > 0;
    return { date, today: b.today, branchId, branchName: b.name, ...book, previousClosing: hadYesterday ? yesterday.totals.closing : null };
  });
}

async function checkDay(tx: Tx, a: TenantUserContext, branchId: string, date: string) {
  const b = await branchToday(tx, a, branchId);
  if (date > b.today) throw badRequest('That day has not started yet.');
}

export default async function cashBookRoutes(app: FastifyInstance) {
  const guard = { preHandler: [requirePermission(POS.cashbook)] };

  app.get('/', guard, async (req) => cashBook(userCtx(req), req.query));

  app.put('/opening', guard, async (req) => {
    const a = userCtx(req);
    const body = parse(openingBody, req.body);
    const branchId = pickBranch(a, body.branchId);
    await withTenant(a.tenantId, async (tx) => {
      await checkDay(tx, a, branchId, body.date);
      const amount = cents(body.amount).toFixed(2);
      await tx.insert(cashBookDays)
        .values({ tenantId: a.tenantId, branchId, businessDate: body.date, openingAmount: amount, updatedBy: a.userId, updatedByName: a.user.fullName })
        .onConflictDoUpdate({
          target: [cashBookDays.tenantId, cashBookDays.branchId, cashBookDays.businessDate],
          set: { openingAmount: amount, updatedBy: a.userId, updatedByName: a.user.fullName, updatedAt: new Date() },
        });
      await audit(tx, req, { action: 'pos.cashbook.opening', entityType: 'cash_book_day', summary: `Cash Book opening for ${body.date} set to ${amount}` });
    });
    return cashBook(a, { date: body.date, branchId });
  });

  app.post('/entries', guard, async (req) => {
    const a = userCtx(req);
    const body = parse(entryBody, req.body);
    const branchId = pickBranch(a, body.branchId);
    await withTenant(a.tenantId, async (tx) => {
      await checkDay(tx, a, branchId, body.date);
      const [row] = await tx.insert(cashBookEntries).values({
        tenantId: a.tenantId, branchId, businessDate: body.date, type: body.type, paidTo: body.paidTo, reason: body.reason,
        amount: cents(body.amount).toFixed(2), isExpense: body.isExpense, createdBy: a.userId, createdByName: a.user.fullName,
      }).returning({ id: cashBookEntries.id });
      await audit(tx, req, {
        action: `pos.cashbook.${body.type}`, entityType: 'cash_book_entry', entityId: row.id,
        summary: `Cash Book ${body.type === 'add' ? 'add' : 'reduce'} ${cents(body.amount).toFixed(2)} on ${body.date}: ${body.paidTo} (${body.reason})${body.type === 'reduce' && !body.isExpense ? ', not an expense' : ''}`,
      });
    });
    return cashBook(a, { date: body.date, branchId });
  });

  app.delete('/entries/:id', guard, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as { id?: string }).id, 'Entry');
    const res = await withTenant(a.tenantId, async (tx) => {
      const [e] = await tx.select().from(cashBookEntries).where(and(eq(cashBookEntries.tenantId, a.tenantId), eq(cashBookEntries.id, id)));
      if (!e) throw notFound('Entry not found.');
      pickBranch(a, e.branchId);
      await tx.delete(cashBookEntries).where(eq(cashBookEntries.id, id));
      await audit(tx, req, { action: 'pos.cashbook.delete', entityType: 'cash_book_entry', entityId: id, summary: `Cash Book entry removed: ${e.type} ${e.amount} on ${e.businessDate}, ${e.paidTo} (${e.reason})` });
      return { date: e.businessDate, branchId: e.branchId };
    });
    return cashBook(a, res);
  });
}
