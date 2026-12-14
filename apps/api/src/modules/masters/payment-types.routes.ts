/** Payment types (/api/payment-types): cash, card, Fawran, … that sales can be paid with. */
import { P, PAYMENT_METHODS, PAYMENT_METHOD_LABELS, bulkIdsSchema, bulkImportSchema, paginationQuery, paymentTypeSchema } from '@biz/shared';
import { and, asc, count, eq, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { runBulk, summarize } from '../../core/bulk';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant, type Tx } from '../../core/db';
import { badRequest, conflict, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';

const { paymentTypes } = schema;
const listQuery = paginationQuery.extend({ method: z.enum(PAYMENT_METHODS).optional() });
const importBody = bulkImportSchema.extend({ updateExisting: z.boolean().default(false) });
type Body = z.output<typeof paymentTypeSchema>;
type Row = typeof paymentTypes.$inferSelect;

/** Accepts the method's label or key in Excel ("Bank transfer", "bank_transfer", "Fawran" → bank transfer). */
const METHOD_BY_TEXT = new Map<string, string>([
  ...PAYMENT_METHODS.map((m) => [m.replace('_', ''), m] as [string, string]),
  ...Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => [v.toLowerCase().replace(/[^a-z]/g, ''), k] as [string, string]),
  ['transfer', 'bank_transfer'], ['banktransfer', 'bank_transfer'], ['wallet', 'wallet'], ['', 'other'],
]);

const present = ({ deletedAt, tenantId, ...rest }: Row) => rest;
const scope = (a: TenantUserContext) => and(eq(paymentTypes.tenantId, a.tenantId), isNull(paymentTypes.deletedAt));

async function getOne(tx: Tx, a: TenantUserContext, id: string) {
  const [r] = await tx.select().from(paymentTypes).where(and(scope(a), eq(paymentTypes.id, id)));
  if (!r) throw notFound('Payment type');
  return r;
}

async function assertUnique(tx: Tx, a: TenantUserContext, b: Body, exceptId?: string) {
  const dup = await tx
    .select({ code: paymentTypes.code, name: paymentTypes.name })
    .from(paymentTypes)
    .where(and(scope(a), or(sql`lower(${paymentTypes.code}) = ${b.code.toLowerCase()}`, sql`lower(${paymentTypes.name}) = ${b.name.toLowerCase()}`), exceptId ? ne(paymentTypes.id, exceptId) : undefined));
  if (dup.length) throw conflict(dup[0].code.toLowerCase() === b.code.toLowerCase() ? `Another payment type already uses the code ${b.code}.` : `A payment type named ${b.name} already exists.`);
}

async function create(tx: Tx, req: FastifyRequest, a: TenantUserContext, b: Body) {
  await assertUnique(tx, a, b);
  const [r] = await tx.insert(paymentTypes).values({ ...b, description: b.description ?? null, tenantId: a.tenantId }).returning();
  await audit(tx, req, { action: 'payment_type.create', entityType: 'payment_type', entityId: r.id, summary: `Created payment type ${r.name}`, after: present(r) });
  return r;
}

async function update(tx: Tx, req: FastifyRequest, a: TenantUserContext, id: string, b: Body) {
  const before = await getOne(tx, a, id);
  await assertUnique(tx, a, b, id);
  const [after] = await tx.update(paymentTypes).set({ ...b, description: b.description ?? null }).where(and(scope(a), eq(paymentTypes.id, id))).returning();
  await audit(tx, req, { action: 'payment_type.update', entityType: 'payment_type', entityId: id, summary: `Updated payment type ${after.name}`, before: present(before), after: present(after) });
  return after;
}

async function remove(tx: Tx, req: FastifyRequest, a: TenantUserContext, id: string) {
  const r = await getOne(tx, a, id);
  await tx.update(paymentTypes).set({ deletedAt: new Date(), status: 'inactive' }).where(eq(paymentTypes.id, id));
  await audit(tx, req, { action: 'payment_type.delete', entityType: 'payment_type', entityId: id, summary: `Deleted payment type ${r.name}`, before: present(r) });
}

export default async function paymentTypeRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePermission(P.paymentTypes.view)] }, async (req) => {
    const a = userCtx(req);
    const q = parse(listQuery, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const s = q.search ? `%${q.search.replace(/[%_\\]/g, (ch) => '\\' + ch)}%` : null;
      const where = and(
        scope(a),
        s ? or(ilike(paymentTypes.name, s), ilike(paymentTypes.code, s), ilike(paymentTypes.description, s)) : undefined,
        q.status ? eq(paymentTypes.status, q.status) : undefined,
        q.method ? eq(paymentTypes.method, q.method) : undefined,
      );
      const rows = await tx.select().from(paymentTypes).where(where).orderBy(asc(paymentTypes.sortOrder), asc(paymentTypes.name)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(paymentTypes).where(where);
      return { items: rows.map(present), total, page: q.page, pageSize: q.pageSize };
    });
  });

  app.post('/', { preHandler: [requirePermission(P.paymentTypes.create)] }, async (req, reply) => {
    const a = userCtx(req);
    const body = parse(paymentTypeSchema, req.body);
    const r = await withTenant(a.tenantId, (tx) => create(tx, req, a, body));
    reply.status(201);
    return present(r);
  });

  app.put('/:id', { preHandler: [requirePermission(P.paymentTypes.edit)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Payment type');
    const body = parse(paymentTypeSchema, req.body);
    return present(await withTenant(a.tenantId, (tx) => update(tx, req, a, id, body)));
  });

  app.delete('/:id', { preHandler: [requirePermission(P.paymentTypes.delete)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Payment type');
    await withTenant(a.tenantId, (tx) => remove(tx, req, a, id));
    return { ok: true };
  });

  app.post('/bulk-delete', { preHandler: [requirePermission(P.paymentTypes.delete)] }, async (req) => {
    const a = userCtx(req);
    const { ids } = parse(bulkIdsSchema, req.body);
    return summarize(await runBulk(a.tenantId, [...new Set(ids)], {}, async (tx, id) => {
      await remove(tx, req, a, id);
      return { id };
    }));
  });

  /** Excel import: name, code, method, requiresReference (Yes/No), sortOrder, description, status. */
  app.post('/import', { preHandler: [requirePermission(P.paymentTypes.create)] }, async (req) => {
    const a = userCtx(req);
    const body = parse(importBody, req.body);
    if (body.updateExisting && !a.permissions.has(P.paymentTypes.edit)) throw badRequest('You need permission to edit payment types to update existing ones.');
    const results = await runBulk(a.tenantId, body.rows, { dryRun: body.dryRun }, async (tx, row) => {
      const raw: Record<string, unknown> = { ...row };
      for (const k of Object.keys(raw)) if (raw[k] === null) delete raw[k];
      if (raw.method !== undefined) {
        const m = METHOD_BY_TEXT.get(String(raw.method).toLowerCase().replace(/[^a-z]/g, ''));
        if (!m) throw badRequest('Method must be Cash, Card, Bank transfer, Mobile wallet, Cheque or Other.');
        raw.method = m;
      }
      if (typeof raw.status === 'string') raw.status = raw.status.trim().toLowerCase() || undefined;
      const item = parse(paymentTypeSchema, raw);
      if (body.updateExisting) {
        const [existing] = await tx.select({ id: paymentTypes.id, code: paymentTypes.code }).from(paymentTypes).where(and(scope(a), sql`lower(${paymentTypes.code}) = ${item.code.toLowerCase()}`));
        if (existing) {
          await update(tx, req, a, existing.id, { ...item, code: existing.code });
          return { action: 'updated', id: existing.id };
        }
      }
      const r = await create(tx, req, a, item);
      return { action: 'created', id: r.id };
    });
    return summarize(results, body.dryRun);
  });
}
