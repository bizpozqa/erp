/** Loyalty Stamps page (/api/loyalty): every customer with their stamps, history, corrections and the reward settings. */
import { LOYALTY, loyaltyAdjustSchema, loyaltySettingsSchema, normalizeMobile } from '@biz/shared';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { schema, withTenant } from '../../core/db';
import { badRequest, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';
import { invoiceNo } from '../pos/pos.routes';
import { describeCard, lockCard, loyaltyRewards } from './loyalty.service';

const { customers, loyaltyCards, loyaltyEntries, loyaltySettings, posSales } = schema;

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional().default(''),
});

export default async function loyaltyRoutes(app: FastifyInstance) {
  const view = { preHandler: [requirePermission(LOYALTY.view)] };
  const manage = { preHandler: [requirePermission(LOYALTY.manage)] };

  app.get('/settings', view, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => ({ rewards: await loyaltyRewards(tx, a.tenantId) }));
  });

  app.put('/settings', manage, async (req) => {
    const a = userCtx(req);
    const { rewards } = parse(loyaltySettingsSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const before = await loyaltyRewards(tx, a.tenantId);
      await tx.insert(loyaltySettings).values({ tenantId: a.tenantId, rewards })
        .onConflictDoUpdate({ target: loyaltySettings.tenantId, set: { rewards, updatedAt: new Date() } });
      await audit(tx, req, {
        action: 'loyalty.settings.update', entityType: 'loyalty_settings', entityId: a.tenantId, before: { rewards: before }, after: { rewards },
        summary: `Loyalty rewards set to ${rewards.map((r) => `${r.stamps} stamps = ${r.percent}%`).join(', ')}`,
      });
      return { rewards };
    });
  });

  /** Every customer from the till, most stamps first; customers without a card yet show 0. */
  app.get('/customers', view, async (req) => {
    const a = userCtx(req);
    const q = parse(listQuery, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const rewards = await loyaltyRewards(tx, a.tenantId);
      const digits = normalizeMobile(q.search).replace('+', '');
      const like = `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const where = and(
        eq(customers.tenantId, a.tenantId),
        q.search ? or(ilike(customers.name, like), digits.length >= 2 ? ilike(customers.mobile, `%${digits}%`) : undefined) : undefined,
      );
      const rows = await tx
        .select({ id: customers.id, name: customers.name, mobile: customers.mobile, stamps: loyaltyCards.stamps, used: loyaltyCards.used, updatedAt: loyaltyCards.updatedAt })
        .from(customers)
        .leftJoin(loyaltyCards, and(eq(loyaltyCards.tenantId, customers.tenantId), eq(loyaltyCards.customerId, customers.id)))
        .where(where)
        .orderBy(sql`coalesce(${loyaltyCards.stamps}, 0) desc`, asc(customers.name), asc(customers.id))
        .limit(q.pageSize).offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(customers).where(where);
      return {
        items: rows.map((r) => ({ id: r.id, name: r.name, mobile: r.mobile, updatedAt: r.updatedAt, card: describeCard(r.stamps === null ? null : { stamps: r.stamps, used: r.used ?? [] }, rewards) })),
        total, page: q.page, pageSize: q.pageSize,
      };
    });
  });

  const customerCard = async (tenantId: string, id: string) =>
    withTenant(tenantId, async (tx) => {
      const [c] = await tx.select({ id: customers.id, name: customers.name, mobile: customers.mobile }).from(customers).where(and(eq(customers.tenantId, tenantId), eq(customers.id, id)));
      if (!c) throw notFound('Customer');
      const [card] = await tx.select().from(loyaltyCards).where(and(eq(loyaltyCards.tenantId, tenantId), eq(loyaltyCards.customerId, id)));
      const history = await tx
        .select({
          id: loyaltyEntries.id, type: loyaltyEntries.type, change: loyaltyEntries.change, stampsAfter: loyaltyEntries.stampsAfter, rewardPercent: loyaltyEntries.rewardPercent,
          reason: loyaltyEntries.reason, by: loyaltyEntries.createdByName, createdAt: loyaltyEntries.createdAt, saleNumber: posSales.number, discountAmount: posSales.discountAmount,
        })
        .from(loyaltyEntries)
        .leftJoin(posSales, and(eq(posSales.tenantId, loyaltyEntries.tenantId), eq(posSales.id, loyaltyEntries.saleId)))
        .where(and(eq(loyaltyEntries.tenantId, tenantId), eq(loyaltyEntries.customerId, id)))
        .orderBy(desc(loyaltyEntries.createdAt)).limit(100);
      return {
        ...c, card: describeCard(card, await loyaltyRewards(tx, tenantId)),
        history: history.map(({ saleNumber, ...h }) => ({ ...h, invoiceNo: saleNumber === null ? null : invoiceNo(saleNumber) })),
      };
    });

  app.get('/customers/:id', view, async (req) => customerCard(userCtx(req).tenantId, idParam((req.params as { id?: string }).id, 'Customer')));

  /** Correct a card by hand, e.g. to bring over the stamps of a paper card. */
  app.post('/customers/:id/adjust', manage, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as { id?: string }).id, 'Customer');
    const body = parse(loyaltyAdjustSchema, req.body);
    await withTenant(a.tenantId, async (tx) => {
      const [c] = await tx.select().from(customers).where(and(eq(customers.tenantId, a.tenantId), eq(customers.id, id)));
      if (!c) throw notFound('Customer');
      const card = await lockCard(tx, a.tenantId, id);
      const stamps = card.stamps + body.change;
      if (stamps < 0) throw badRequest(`The customer only has ${card.stamps} stamps.`, { fields: { change: 'Too many' } });
      await tx.update(loyaltyCards).set({ stamps, updatedAt: new Date() }).where(eq(loyaltyCards.id, card.id));
      await tx.insert(loyaltyEntries).values({ tenantId: a.tenantId, customerId: id, type: 'adjust', change: body.change, stampsAfter: stamps, reason: body.reason, createdBy: a.userId, createdByName: a.user.fullName });
      await audit(tx, req, { action: 'loyalty.stamps.adjust', entityType: 'customer', entityId: id, summary: `Stamps of ${c.name} changed by ${body.change > 0 ? '+' : ''}${body.change} to ${stamps}: ${body.reason}` });
    });
    return customerCard(a.tenantId, id);
  });
}
