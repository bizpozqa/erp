/**
 * POS Billing (/api/pos). Sales are made in the user's active branch. Prices, discounts and
 * totals are always worked out here from the master data, never taken from the browser.
 */
import { normalizeMobile, POS, posCancelSchema, posCustomerSchema, posSaleSchema } from '@biz/shared';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isModuleEnabledForBranch } from '../../core/access';
import { audit } from '../../core/audit';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant, type Tx } from '../../core/db';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { describeCard, lockCard, loyaltyOn, loyaltyRewards, pickReward, recordSale, reverseSale } from '../loyalty/loyalty.service';
import { requireAnyPermission, requirePermission, userCtx } from '../../plugins/guards';

const { catalogItems, categories, paymentTypes, users, posSales, posSaleItems, posSalePayments, branches, itemStock, packageItems, posShifts, tenants, customers, loyaltyCards, loyaltyEntries } = schema;

const cents = (n: number) => Math.round(n * 100) / 100;
export const invoiceNo = (n: number) => `INV-${String(n).padStart(6, '0')}`;

async function activeBranch(tx: Tx, a: TenantUserContext) {
  if (!a.activeBranchId) throw badRequest('Choose a branch at the top of the screen before billing.');
  if (!(await isModuleEnabledForBranch(tx, a.tenantId, 'pos', a.activeBranchId))) throw forbidden('POS Billing is not switched on for this branch.');
  return a.activeBranchId;
}

/** Active users who work in the branch: company-wide users plus those assigned to it. */
function staffOfBranch(tx: Tx, a: TenantUserContext, branchId: string) {
  return tx
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .where(and(
      eq(users.tenantId, a.tenantId), isNull(users.deletedAt), eq(users.status, 'active'),
      or(eq(users.isOwner, true), eq(users.allBranches, true), sql`exists (select 1 from user_branch_access x where x.user_id = "users"."id" and x.branch_id = ${branchId})`),
    ))
    .orderBy(asc(users.sortOrder), asc(users.fullName));
}

type Shift = typeof posShifts.$inferSelect;

/** Only users whose role works in shifts (Cashier) must Day Open; the owner never does. */
const needsShift = (a: TenantUserContext) => !a.user.isOwner && a.permissions.has(POS.shift);

/** The user's open shift at this branch, if any. */
async function openShift(tx: Tx, a: TenantUserContext, branchId: string, lock?: 'share' | 'update'): Promise<Shift | null> {
  const q = tx.select().from(posShifts)
    .where(and(eq(posShifts.tenantId, a.tenantId), eq(posShifts.branchId, branchId), eq(posShifts.userId, a.userId), isNull(posShifts.closedAt)));
  const [sh] = lock ? await q.for(lock) : await q;
  return sh ?? null;
}

/** Closes a shift the caller has locked for update, so no bill can slip in after its report is made. */
async function closeShift(tx: Tx, req: FastifyRequest, a: TenantUserContext, sh: Shift) {
  const closedAt = new Date();
  const report = await shiftReport(tx, a, { ...sh, closedAt });
  await tx.update(posShifts).set({ closedAt, report }).where(eq(posShifts.id, sh.id));
  const who = sh.userId === a.userId ? `Day closed by ${a.user.fullName}` : `Shift of ${sh.userName} closed by ${a.user.fullName}`;
  await audit(tx, req, { action: 'pos.shift.close', entityType: 'pos_shift', entityId: sh.id, summary: `${who}: ${report.bills} bills, ${report.sales.toFixed(2)}` });
  return report;
}

/**
 * The cashier's own report for one shift: bills, sales, discount, tips, money per payment type
 * (cash after change given back) and the best-selling service, product and package.
 */
async function shiftReport(tx: Tx, a: TenantUserContext, sh: Shift) {
  const sales = await tx.select().from(posSales).where(and(eq(posSales.tenantId, a.tenantId), eq(posSales.shiftId, sh.id), eq(posSales.status, 'completed')));
  const ids = sales.map((x) => x.id);
  const pays = ids.length ? await tx.select().from(posSalePayments).where(inArray(posSalePayments.saleId, ids)).orderBy(asc(posSalePayments.position)) : [];
  const items = ids.length ? await tx.select().from(posSaleItems).where(inArray(posSaleItems.saleId, ids)) : [];
  const types = await tx.select({ id: paymentTypes.id, name: paymentTypes.name, method: paymentTypes.method }).from(paymentTypes)
    .where(and(eq(paymentTypes.tenantId, a.tenantId), isNull(paymentTypes.deletedAt), eq(paymentTypes.status, 'active')))
    .orderBy(asc(paymentTypes.sortOrder), asc(paymentTypes.name));

  // Every active payment type is listed (0 when unused), plus any used type no longer active.
  const byType = new Map<string, { name: string; method: string; amount: number }>();
  for (const t of types) byType.set(t.id, { name: t.name, method: t.method, amount: 0 });
  const changeLeft = new Map(sales.map((x) => [x.id, Number(x.changeDue ?? 0)]));
  for (const p of pays) {
    let amount = Number(p.amount);
    // Change handed back comes out of the cash taken for that bill.
    if (p.method === 'cash' && (changeLeft.get(p.saleId) ?? 0) > 0) {
      const back = Math.min(amount, changeLeft.get(p.saleId)!);
      amount -= back;
      changeLeft.set(p.saleId, changeLeft.get(p.saleId)! - back);
    }
    const row = byType.get(p.paymentTypeId) ?? { name: p.paymentTypeName, method: p.method, amount: 0 };
    row.amount = cents(row.amount + amount);
    byType.set(p.paymentTypeId, row);
  }

  const top = (kind: string) => {
    const m = new Map<string, { name: string; quantity: number; amount: number }>();
    for (const i of items.filter((x) => x.kind === kind)) {
      const r = m.get(i.itemId) ?? { name: i.name, quantity: 0, amount: 0 };
      r.quantity += Number(i.quantity);
      r.amount = cents(r.amount + Number(i.lineTotal));
      m.set(i.itemId, r);
    }
    return [...m.values()].sort((x, y) => y.quantity - x.quantity || y.amount - x.amount)[0] ?? null;
  };
  const sum = (f: (x: (typeof sales)[number]) => number) => cents(sales.reduce((acc, x) => acc + f(x), 0));
  return {
    shiftId: sh.id, cashier: sh.userName, businessDate: sh.businessDate, openedAt: sh.openedAt, closedAt: sh.closedAt ?? new Date(),
    bills: sales.length,
    sales: sum((x) => Number(x.total)),
    discount: sum((x) => Number(x.discountAmount)),
    tips: sum((x) => Number(x.tipAmount)),
    payments: [...byType.values()].map(({ name, method, amount }) => ({ name, method, amount })),
    topService: top('service'), topProduct: top('product'), topPackage: top('package'),
  };
}

/**
 * Takes sold products out of the branch's stock (direction -1) or puts them back (1); a package
 * moves the products it contains. Only tracked products (with a stock row) change, and stock may go below zero.
 */
async function moveStock(tx: Tx, a: TenantUserContext, branchId: string, lines: { kind: string; itemId: string; quantity: string }[], direction: 1 | -1) {
  const moved = new Map<string, number>();
  const add = (id: string, q: number) => moved.set(id, (moved.get(id) ?? 0) + q);
  for (const l of lines) if (l.kind === 'product') add(l.itemId, Number(l.quantity));
  const pkgLines = lines.filter((l) => l.kind === 'package');
  if (pkgLines.length) {
    const comps = await tx.select({ packageId: packageItems.packageId, itemId: packageItems.itemId, quantity: packageItems.quantity, kind: catalogItems.kind })
      .from(packageItems).innerJoin(catalogItems, eq(catalogItems.id, packageItems.itemId))
      .where(and(eq(packageItems.tenantId, a.tenantId), inArray(packageItems.packageId, pkgLines.map((l) => l.itemId))));
    for (const l of pkgLines) for (const c of comps) if (c.packageId === l.itemId && c.kind === 'product') add(c.itemId, Number(c.quantity) * Number(l.quantity));
  }
  for (const [itemId, q] of moved) {
    await tx.update(itemStock).set({ quantity: sql`${itemStock.quantity} + ${q * direction}`, updatedAt: new Date() })
      .where(and(eq(itemStock.tenantId, a.tenantId), eq(itemStock.branchId, branchId), eq(itemStock.itemId, itemId)));
  }
}

export default async function posRoutes(app: FastifyInstance) {
  /** Day Open / Close: the current user's shift at the active branch. */
  app.get('/shift', { preHandler: [requirePermission(POS.open)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const branchId = await activeBranch(tx, a);
      const required = needsShift(a);
      return { shift: required ? await openShift(tx, a, branchId) : null, required, serverTime: new Date() };
    });
  });

  app.post('/shift/open', { preHandler: [requirePermission(POS.open)] }, async (req, reply) => {
    const a = userCtx(req);
    if (!needsShift(a)) throw badRequest('Your role does not work in shifts: you can sell without Day Open.');
    const sh = await withTenant(a.tenantId, async (tx) => {
      const branchId = await activeBranch(tx, a);
      const existing = await openShift(tx, a, branchId);
      if (existing) return existing;
      // The business day is today's date where the branch is (branch time zone, else the company's).
      const [{ day }] = await tx
        .select({ day: sql<string>`(now() at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'))::date::text` })
        .from(branches).innerJoin(tenants, eq(tenants.id, branches.tenantId))
        .where(eq(branches.id, branchId));
      const [row] = await tx.insert(posShifts).values({ tenantId: a.tenantId, branchId, userId: a.userId, userName: a.user.fullName, businessDate: day }).returning();
      await audit(tx, req, { action: 'pos.shift.open', entityType: 'pos_shift', entityId: row.id, summary: `Day opened by ${a.user.fullName} for ${day}` });
      return row;
    });
    reply.status(201);
    return { shift: sh };
  });

  /** The report shown in the Close popup (before the day is closed). */
  app.get('/shift/report', { preHandler: [requirePermission(POS.open)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const sh = await openShift(tx, a, await activeBranch(tx, a));
      if (!sh) throw badRequest('The day is not open.');
      return shiftReport(tx, a, sh);
    });
  });

  app.post('/shift/close', { preHandler: [requirePermission(POS.open)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const sh = await openShift(tx, a, await activeBranch(tx, a), 'update');
      if (!sh) throw badRequest('The day is not open.');
      return closeShift(tx, req, a, sh);
    });
  });

  /** Close another cashier's shift (Shift Report → Open shifts). */
  app.post('/shifts/:id/close', { preHandler: [requirePermission(POS.closeShift)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Shift');
    return withTenant(a.tenantId, async (tx) => {
      const [sh] = await tx.select().from(posShifts).where(and(eq(posShifts.tenantId, a.tenantId), eq(posShifts.id, id))).for('update');
      if (!sh || (!a.allBranches && !a.branches.some((b) => b.id === sh.branchId))) throw notFound('Shift');
      if (sh.closedAt) throw conflict('This shift is already closed.');
      return closeShift(tx, req, a, sh);
    });
  });

  /**
   * Recent bills for the Recent bills tab: the bills of the user's open shift, newest first.
   * Users who do not work in shifts see their own bills from today at this branch.
   */
  app.get('/shift/bills', { preHandler: [requirePermission(POS.open)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const branchId = await activeBranch(tx, a);
      let where;
      let openedAt: Date | null = null;
      if (needsShift(a)) {
        const sh = await openShift(tx, a, branchId);
        if (!sh) return { openedAt: null, bills: [], count: 0, total: 0 };
        openedAt = sh.openedAt;
        where = and(eq(posSales.tenantId, a.tenantId), eq(posSales.shiftId, sh.id), eq(posSales.status, 'completed'));
      } else {
        where = and(
          eq(posSales.tenantId, a.tenantId), eq(posSales.branchId, branchId), eq(posSales.cashierUserId, a.userId), eq(posSales.status, 'completed'),
          sql`(${posSales.createdAt} at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'))::date = (now() at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'))::date`,
        );
      }
      const rows = await tx
        .select({
          id: posSales.id, number: posSales.number, createdAt: posSales.createdAt, total: posSales.total,
          customerName: posSales.customerName, paymentTypeName: posSales.paymentTypeName,
          items: sql<number>`(select coalesce(sum(i.quantity), 0)::float from pos_sale_items i where i.sale_id = ${posSales.id})`,
          payments: sql<string[]>`(select coalesce(array_agg(p.payment_type_name order by p.position), '{}') from pos_sale_payments p where p.sale_id = ${posSales.id})`,
        })
        .from(posSales)
        .innerJoin(branches, eq(branches.id, posSales.branchId))
        .innerJoin(tenants, eq(tenants.id, posSales.tenantId))
        .where(where)
        .orderBy(desc(posSales.number))
        .limit(200);
      const bills = rows.map((r) => ({ ...r, invoiceNo: invoiceNo(r.number), payments: r.payments.length ? [...new Set(r.payments)] : [r.paymentTypeName] }));
      return { openedAt, bills, count: bills.length, total: cents(bills.reduce((acc, b) => acc + Number(b.total), 0)) };
    });
  });

  /**
   * My Sales Report: one row per business day for the signed-in user.
   * bills = bills they rang up; services, service amount (after discount) and commission = lines where they are the staff.
   */
  const myQuery = z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-14'),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-14'),
  });
  app.get('/my-report', { preHandler: [requirePermission(POS.open)] }, async (req) => {
    const a = userCtx(req);
    const q = parse(myQuery, req.query);
    if (q.from > q.to) throw badRequest('The start date is after the end date.');
    return withTenant(a.tenantId, async (tx) => {
      const day = sql<string>`coalesce(${posSales.businessDate}, (${posSales.createdAt} at time zone coalesce(${tenants.timezone}, 'UTC'))::date)`;
      const inRange = and(eq(posSales.tenantId, a.tenantId), eq(posSales.status, 'completed'), sql`${day} between ${q.from}::date and ${q.to}::date`);
      const billRows = await tx
        .select({ day: sql<string>`${day}::text`, bills: sql<number>`count(*)::int` })
        .from(posSales).innerJoin(tenants, eq(tenants.id, posSales.tenantId))
        .where(and(inRange, eq(posSales.cashierUserId, a.userId)))
        .groupBy(day);
      const lineRows = await tx
        .select({
          day: sql<string>`${day}::text`,
          services: sql<number>`coalesce(sum(case when ${posSaleItems.kind} = 'service' then ${posSaleItems.quantity} else 0 end), 0)::float`,
          amount: sql<number>`coalesce(sum(case when ${posSaleItems.kind} = 'service' then coalesce(${posSaleItems.netAmount}, ${posSaleItems.lineTotal}) else 0 end), 0)::float`,
          commission: sql<number>`coalesce(sum(${posSaleItems.commissionAmount}), 0)::float`,
        })
        .from(posSaleItems)
        .innerJoin(posSales, eq(posSales.id, posSaleItems.saleId))
        .innerJoin(tenants, eq(tenants.id, posSales.tenantId))
        .where(and(inRange, eq(posSaleItems.staffUserId, a.userId)))
        .groupBy(day);
      const byDay = new Map<string, { date: string; bills: number; services: number; amount: number; commission: number }>();
      const row = (d: string) => byDay.get(d) ?? byDay.set(d, { date: d, bills: 0, services: 0, amount: 0, commission: 0 }).get(d)!;
      for (const r of billRows) row(r.day).bills = r.bills;
      for (const r of lineRows) Object.assign(row(r.day), { services: Number(r.services), amount: cents(Number(r.amount)), commission: cents(Number(r.commission)) });
      const days = [...byDay.values()].sort((x, y) => (x.date < y.date ? 1 : -1));
      const totals = days.reduce((t, d) => ({ bills: t.bills + d.bills, services: t.services + d.services, amount: cents(t.amount + d.amount), commission: cents(t.commission + d.commission) }),
        { bills: 0, services: 0, amount: 0, commission: 0 });
      return { from: q.from, to: q.to, name: a.user.fullName, days, totals };
    });
  });

  /** Everything the billing screen needs in one call. */
  app.get('/catalog', { preHandler: [requirePermission(POS.open)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const branchId = await activeBranch(tx, a);
      // How much of each item this branch sold in the last 10 days, so the best sellers come first.
      const sold = tx
        .select({ itemId: posSaleItems.itemId, qty: sql<string>`sum(${posSaleItems.quantity})`.as('qty') })
        .from(posSaleItems)
        .innerJoin(posSales, and(eq(posSales.tenantId, posSaleItems.tenantId), eq(posSales.id, posSaleItems.saleId)))
        .where(and(
          eq(posSales.tenantId, a.tenantId), eq(posSales.branchId, branchId), eq(posSales.status, 'completed'),
          sql`${posSales.createdAt} > now() - interval '10 days'`,
        ))
        .groupBy(posSaleItems.itemId)
        .as('sold');
      const items = await tx
        .select({
          id: catalogItems.id, kind: catalogItems.kind, code: catalogItems.code, name: catalogItems.name, price: catalogItems.price, openPrice: catalogItems.openPrice, favorite: catalogItems.favorite,
          barcode: catalogItems.barcode, categoryId: catalogItems.categoryId, category: categories.name,
          // Stock in this branch; null when the product's stock is not tracked.
          stock: sql<string | null>`${itemStock.quantity}`,
          sold10: sql<string>`coalesce(${sold.qty}, 0)`,
        })
        .from(catalogItems)
        .leftJoin(categories, eq(categories.id, catalogItems.categoryId))
        .leftJoin(itemStock, and(eq(itemStock.itemId, catalogItems.id), eq(itemStock.branchId, branchId)))
        .leftJoin(sold, eq(sold.itemId, catalogItems.id))
        .where(and(eq(catalogItems.tenantId, a.tenantId), isNull(catalogItems.deletedAt), eq(catalogItems.status, 'active')))
        // Favorites first, then the best sellers.
        .orderBy(desc(catalogItems.favorite), sql`coalesce(${sold.qty}, 0) desc`, asc(catalogItems.name));
      const pay = await tx
        .select({ id: paymentTypes.id, name: paymentTypes.name, code: paymentTypes.code, method: paymentTypes.method, requiresReference: paymentTypes.requiresReference })
        .from(paymentTypes)
        .where(and(eq(paymentTypes.tenantId, a.tenantId), isNull(paymentTypes.deletedAt), eq(paymentTypes.status, 'active')))
        .orderBy(asc(paymentTypes.sortOrder), asc(paymentTypes.name));
      const staff = await staffOfBranch(tx, a, branchId);
      // Settings → General → Tips settings: who a new tip goes to before the cashier changes it.
      const [ts] = await tx.select({ tipDefault: schema.tenantSettings.tipDefault }).from(schema.tenantSettings).where(eq(schema.tenantSettings.tenantId, a.tenantId));
      const tipStaffId = ts?.tipDefault === 'logged' && staff.some((s) => s.id === a.userId) ? a.userId : null;
      return {
        items: items.map((i) => ({ ...i, sold10: Number(i.sold10), stock: i.kind === 'product' && i.stock !== null ? Number(i.stock) : null })),
        paymentTypes: pay, staff, canDiscount: a.permissions.has(POS.discount),
        // Cashiers (users who work in shifts) do the services they bill, so the till skips the staff picker for them.
        tipStaffId,
        defaultStaffId: needsShift(a) && staff.some((s) => s.id === a.userId) ? a.userId : null,
      };
    });
  });

  /**
   * Customer search for the till: matches part of the name or part of the mobile number.
   * With no search text it lists the newest customers.
   */
  const customerQuery = z.object({ q: z.string().trim().max(100).optional().default('') });
  app.get('/customers', { preHandler: [requirePermission(POS.open)] }, async (req) => {
    const a = userCtx(req);
    const { q } = parse(customerQuery, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const digits = normalizeMobile(q).replace('+', '');
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const where = and(
        eq(customers.tenantId, a.tenantId),
        q ? or(ilike(customers.name, like), digits.length >= 2 ? ilike(customers.mobile, `%${digits}%`) : undefined) : undefined,
      );
      const rows = await tx.select({ id: customers.id, name: customers.name, mobile: customers.mobile }).from(customers).where(where)
        .orderBy(q ? sql`(${customers.mobile} = ${normalizeMobile(q)}) desc` : desc(customers.createdAt), asc(customers.name)).limit(20);
      return { items: rows };
    });
  });

  /** The picked customer's stamp card for the till; null when Loyalty Stamps is off at this branch. */
  app.get('/customers/:id/loyalty', { preHandler: [requirePermission(POS.open)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Customer');
    return withTenant(a.tenantId, async (tx) => {
      if (!(await loyaltyOn(tx, a, await activeBranch(tx, a)))) return { card: null };
      const [card] = await tx.select().from(loyaltyCards).where(and(eq(loyaltyCards.tenantId, a.tenantId), eq(loyaltyCards.customerId, id)));
      return { card: describeCard(card, await loyaltyRewards(tx, a.tenantId)) };
    });
  });

  app.post('/customers', { preHandler: [requirePermission(POS.open)] }, async (req, reply) => {
    const a = userCtx(req);
    const body = parse(posCustomerSchema, req.body);
    const c = await withTenant(a.tenantId, async (tx) => {
      const [same] = await tx.select().from(customers).where(and(eq(customers.tenantId, a.tenantId), eq(customers.mobile, body.mobile)));
      if (same) throw conflict(`This mobile number is already saved for ${same.name}. Search for it instead.`);
      const [row] = await tx.insert(customers).values({ tenantId: a.tenantId, name: body.name, mobile: body.mobile, createdBy: a.userId })
        .onConflictDoNothing().returning();
      if (!row) throw conflict('This mobile number is already saved. Search for it instead.');
      await audit(tx, req, { action: 'pos.customer.create', entityType: 'customer', entityId: row.id, summary: `Customer ${row.name} (${row.mobile}) added` });
      return row;
    });
    reply.status(201);
    return { id: c.id, name: c.name, mobile: c.mobile };
  });

  app.post('/sales', { preHandler: [requirePermission(POS.open)] }, async (req, reply) => {
    const a = userCtx(req);
    const body = parse(posSaleSchema, req.body);
    const sale = await withTenant(a.tenantId, async (tx) => {
      const branchId = await activeBranch(tx, a);
      // Sales belong to the cashier's open day (Day Open → Close).
      // Others sell straight away and their sales count on today's date in the branch's time zone.
      const shift = needsShift(a) ? await openShift(tx, a, branchId, 'share') : null;
      if (!shift && needsShift(a)) throw badRequest('Open the day first (Day Open).', { code: 'DAY_NOT_OPEN' });
      const businessDate = shift?.businessDate ?? (await tx
        .select({ day: sql<string>`(now() at time zone coalesce(${branches.timezone}, ${tenants.timezone}, 'UTC'))::date::text` })
        .from(branches).innerJoin(tenants, eq(tenants.id, branches.tenantId)).where(eq(branches.id, branchId)))[0]!.day;

      const [customer] = body.customerId
        ? await tx.select().from(customers).where(and(eq(customers.tenantId, a.tenantId), eq(customers.id, body.customerId)))
        : [];
      if (body.customerId && !customer) throw badRequest('The customer was not found. Pick them again.');

      const ids = [...new Set(body.items.map((i) => i.itemId))];
      const found = await tx
        .select()
        .from(catalogItems)
        .where(and(eq(catalogItems.tenantId, a.tenantId), inArray(catalogItems.id, ids), isNull(catalogItems.deletedAt), eq(catalogItems.status, 'active')));
      const byId = new Map(found.map((f) => [f.id, f]));
      const missing = body.items.filter((i) => !byId.has(i.itemId));
      if (missing.length) throw badRequest('Some items in the cart are no longer for sale. Refresh and try again.');

      const staffIds = [...new Set(body.items.map((i) => i.staffUserId).filter((x): x is string => !!x))];
      const staff = staffIds.length ? (await staffOfBranch(tx, a, branchId)).filter((s) => staffIds.includes(s.id)) : [];
      const staffById = new Map(staff.map((s) => [s.id, s.fullName]));

      const lines = body.items.map((i, position) => {
        const item = byId.get(i.itemId)!;
        // Services and packages are delivered by a staff member, so the till asks who.
        if (item.kind !== 'product' && !i.staffUserId) throw badRequest(`Choose the staff member for "${item.name}".`);
        if (i.staffUserId && !staffById.has(i.staffUserId)) throw badRequest(`The staff member chosen for "${item.name}" does not work in this branch.`);
        if (item.kind !== 'product' && !Number.isInteger(i.quantity)) throw badRequest(`${item.name}: services and packages are sold in whole numbers.`);
        // Open price: the cashier's price for this line; every other item sells at its saved price.
        const unit = item.openPrice && i.unitPrice !== undefined && i.unitPrice !== null ? cents(i.unitPrice) : Number(item.price);
        return {
          tenantId: a.tenantId, itemId: item.id, kind: item.kind, code: item.code, name: item.name,
          unitPrice: unit.toFixed(2), quantity: String(i.quantity), lineTotal: cents(unit * i.quantity).toFixed(2),
          staffUserId: i.staffUserId ?? null, staffName: i.staffUserId ? staffById.get(i.staffUserId)! : null, position,
        };
      });
      const subtotal = cents(lines.reduce((s, l) => s + Number(l.lineTotal), 0));

      // Loyalty Stamps: a reward is the bill's discount, so it needs no discount permission but cannot be added to one.
      const loyalty = customer && (await loyaltyOn(tx, a, branchId))
        ? { rewards: await loyaltyRewards(tx, a.tenantId), card: await lockCard(tx, a.tenantId, customer.id) }
        : null;
      if (body.loyaltyReward && !loyalty) throw badRequest(customer ? 'Loyalty Stamps is not switched on for this branch.' : 'Pick the customer to use a loyalty reward.');
      const reward = body.loyaltyReward && loyalty ? pickReward(loyalty.card, loyalty.rewards, body.loyaltyReward) : null;

      let discountAmount = 0;
      const manual = body.discount && body.discount.value > 0 ? body.discount : null;
      if (reward && manual) throw badRequest('A loyalty reward cannot be used together with another discount.');
      const d = reward ? { type: 'percent' as const, value: reward.percent } : manual;
      if (d) {
        if (!reward && !a.permissions.has(POS.discount)) throw forbidden('You are not allowed to give discounts.');
        if (d.type === 'percent' && d.value > 100) throw badRequest('A percentage discount cannot be more than 100%.', { fields: { discount: 'Max 100%' } });
        if (d.type === 'amount' && d.value > subtotal) throw badRequest('The discount cannot be more than the subtotal.', { fields: { discount: 'Too large' } });
        discountAmount = cents(d.type === 'percent' ? (subtotal * d.value) / 100 : d.value);
      }
      const total = cents(subtotal - discountAmount);

      // Spread the bill discount over the lines by value (the last line takes the rounding),
      // then work out staff commission on each service from its value after discount.
      let discountLeft = discountAmount;
      const priced = lines.map((l, n) => {
        const share = n === lines.length - 1 ? cents(discountLeft) : subtotal ? cents((discountAmount * Number(l.lineTotal)) / subtotal) : 0;
        discountLeft = cents(discountLeft - share);
        const net = cents(Number(l.lineTotal) - share);
        const item = byId.get(l.itemId)!;
        const rate = item.kind === 'service' && l.staffUserId && item.commissionType && Number(item.commissionValue) > 0 ? Number(item.commissionValue) : null;
        const commission = rate === null ? 0 : item.commissionType === 'percent' ? cents((net * rate) / 100) : cents(rate * Number(l.quantity));
        return {
          ...l, discountAmount: share.toFixed(2), netAmount: net.toFixed(2),
          commissionType: rate === null ? null : item.commissionType, commissionRate: rate === null ? null : rate.toFixed(2), commissionAmount: commission.toFixed(2),
        };
      });

      // Tip goes on top of the bill, for one staff member of the branch or shared.
      const tipAmount = body.tip ? cents(body.tip.amount) : 0;
      let tipStaff: { id: string; fullName: string } | null = null;
      if (tipAmount > 0 && body.tip?.staffUserId) {
        tipStaff = (await staffOfBranch(tx, a, branchId)).find((s) => s.id === body.tip!.staffUserId) ?? null;
        if (!tipStaff) throw badRequest('The staff member chosen for the tip does not work in this branch.');
      }
      const due = cents(total + tipAmount);

      // Payments: the bill can be split across payment types (e.g. 60 cash + 40 card).
      const typeIds = [...new Set(body.payments.map((p) => p.paymentTypeId))];
      const types = await tx
        .select()
        .from(paymentTypes)
        .where(and(eq(paymentTypes.tenantId, a.tenantId), inArray(paymentTypes.id, typeIds), isNull(paymentTypes.deletedAt), eq(paymentTypes.status, 'active')));
      const typeById = new Map(types.map((t) => [t.id, t]));
      const pays = body.payments.map((p, position) => {
        const pt = typeById.get(p.paymentTypeId);
        if (!pt) throw badRequest('Choose a payment type.', { fields: { payments: 'Unknown payment type' } });
        if (pt.requiresReference && !p.reference) throw badRequest(`Enter the ${pt.name} reference number.`, { fields: { reference: 'Required' } });
        return { tenantId: a.tenantId, paymentTypeId: pt.id, paymentTypeName: pt.name, method: pt.method, amount: cents(p.amount), reference: p.reference ?? null, position };
      });
      if (!pays.length && due > 0) throw badRequest('Add at least one payment.', { fields: { payments: 'Add at least one payment.' } });
      const paid = cents(pays.reduce((sum, p) => sum + p.amount, 0));
      const nonCash = cents(pays.filter((p) => p.method !== 'cash').reduce((sum, p) => sum + p.amount, 0));
      if (paid < due) throw badRequest(`${(due - paid).toFixed(2)} is still to pay.`, { fields: { payments: 'Too little' } });
      if (nonCash > due) throw badRequest('Card and other non-cash payments cannot be more than the bill. Only cash can give change.', { fields: { payments: 'Too much' } });
      const change = cents(paid - due);
      const first = pays[0] as (typeof pays)[number] | undefined; // none when nothing is due

      // One running invoice number per company; the lock keeps two tills from taking the same one.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'pos_sales:' + a.tenantId}))`);
      const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${posSales.number}), 0) + 1` }).from(posSales).where(eq(posSales.tenantId, a.tenantId));

      const [s] = await tx
        .insert(posSales)
        .values({
          tenantId: a.tenantId, branchId, number: Number(next), cashierUserId: a.userId, cashierName: a.user.fullName,
          subtotal: subtotal.toFixed(2), discountType: d?.type ?? null, discountValue: d ? d.value.toFixed(2) : null, discountAmount: discountAmount.toFixed(2),
          total: due.toFixed(2), tipAmount: tipAmount.toFixed(2), tipStaffUserId: tipStaff?.id ?? null, tipStaffName: tipStaff?.fullName ?? null,
          // The first payment and a joined name ("Cash + Card") keep simple lists readable.
          paymentTypeId: first?.paymentTypeId ?? null, paymentTypeName: [...new Set(pays.map((p) => p.paymentTypeName))].join(' + ') || 'No payment',
          paymentReference: pays.length === 1 ? first!.reference : null,
          amountReceived: paid.toFixed(2), changeDue: change.toFixed(2),
          customerId: customer?.id ?? null, customerName: customer?.name ?? null, customerMobile: customer?.mobile ?? null,
          notes: body.notes ?? null, shiftId: shift?.id ?? null, businessDate,
        })
        .returning();
      await tx.insert(posSaleItems).values(priced.map((l) => ({ ...l, saleId: s.id })));
      if (pays.length) await tx.insert(posSalePayments).values(pays.map((p) => ({ ...p, amount: p.amount.toFixed(2), saleId: s.id })));

      if (loyalty) await recordSale(tx, a, loyalty.card, loyalty.rewards, reward, s.id);

      await moveStock(tx, a, branchId, lines, -1);
      await audit(tx, req, { action: 'pos.sale.create', entityType: 'pos_sale', entityId: s.id, summary: `Sale ${invoiceNo(s.number)} for ${due.toFixed(2)} by ${s.paymentTypeName}` });
      return s;
    });
    reply.status(201);
    return getSale(a, sale.id);
  });

  /**
   * Cancel an invoice. It keeps its number and lines but stops counting everywhere (reports,
   * commission, tips, shifts and Cash Book read completed sales only). Stock and stamps are put back.
   */
  app.post('/sales/:id/cancel', { preHandler: [requirePermission(POS.cancel)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Sale');
    const body = parse(posCancelSchema, req.body);
    await withTenant(a.tenantId, async (tx) => {
      // The row lock keeps two people from canceling (and restocking) the same bill twice.
      const [s] = await tx.select().from(posSales).where(and(eq(posSales.tenantId, a.tenantId), eq(posSales.id, id))).for('update');
      if (!s || (!a.allBranches && !a.branches.some((b) => b.id === s.branchId))) throw notFound('Sale');
      if (s.status !== 'completed') throw conflict('This invoice is already canceled.');
      await tx.update(posSales).set({ status: 'canceled', canceledAt: new Date(), canceledBy: a.userId, canceledByName: a.user.fullName, cancelReason: body.reason }).where(eq(posSales.id, id));
      const lines = await tx.select().from(posSaleItems).where(eq(posSaleItems.saleId, id));
      await moveStock(tx, a, s.branchId, lines, 1);
      await reverseSale(tx, a, id, invoiceNo(s.number));
      await audit(tx, req, { action: 'pos.sale.cancel', entityType: 'pos_sale', entityId: id, summary: `Invoice ${invoiceNo(s.number)} for ${s.total} canceled${body.reason ? `: ${body.reason}` : ''}` });
    });
    return getSale(a, id);
  });

  const listQuery = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) });
  app.get('/sales', { preHandler: [requirePermission(POS.salesView)] }, async (req) => {
    const a = userCtx(req);
    const q = parse(listQuery, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const branchIds = a.allBranches ? null : a.branches.map((b) => b.id);
      const where = and(eq(posSales.tenantId, a.tenantId), branchIds ? (branchIds.length ? inArray(posSales.branchId, branchIds) : sql`false`) : undefined);
      const rows = await tx.select().from(posSales).where(where).orderBy(desc(posSales.number)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(posSales).where(where);
      return { items: rows.map((r) => ({ ...r, invoiceNo: invoiceNo(r.number) })), total, page: q.page, pageSize: q.pageSize };
    });
  });

  app.get('/sales/:id', { preHandler: [requireAnyPermission(POS.open, POS.reports)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Sale');
    const s = await getSale(a, id);
    // Without the sales-history or reports permission, staff can only reopen their own receipts.
    if (s.cashierUserId !== a.userId && !a.permissions.has(POS.salesView) && !a.permissions.has(POS.reports)) throw notFound('Sale');
    return s;
  });
}

async function getSale(a: TenantUserContext, id: string) {
  return withTenant(a.tenantId, async (tx) => {
    const branchIds = a.allBranches ? null : a.branches.map((b) => b.id);
    const [s] = await tx
      .select({ sale: posSales, branchName: branches.name, branchAddress: branches.address, branchPhone: branches.phone })
      .from(posSales)
      .innerJoin(branches, eq(branches.id, posSales.branchId))
      .where(and(eq(posSales.tenantId, a.tenantId), eq(posSales.id, id)));
    if (!s || (branchIds && !branchIds.includes(s.sale.branchId))) throw notFound('Sale');
    const items = await tx.select().from(posSaleItems).where(eq(posSaleItems.saleId, id)).orderBy(asc(posSaleItems.position));
    const payments = await tx.select().from(posSalePayments).where(eq(posSalePayments.saleId, id)).orderBy(asc(posSalePayments.position));
    const [stamp] = await tx.select({ type: loyaltyEntries.type, stampsAfter: loyaltyEntries.stampsAfter }).from(loyaltyEntries).where(and(eq(loyaltyEntries.tenantId, a.tenantId), eq(loyaltyEntries.saleId, id)));
    return { ...s.sale, loyalty: stamp ?? null, invoiceNo: invoiceNo(s.sale.number), branchName: s.branchName, branchAddress: s.branchAddress, branchPhone: s.branchPhone, items, payments };
  });
}

