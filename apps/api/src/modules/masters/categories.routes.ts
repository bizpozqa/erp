/**
 * Master data categories (/api/categories). Products, services and packages pick their
 * category from this list. `appliesTo` limits a category to one kind, or 'all'.
 */
import { CATALOG_KINDS, P, bulkIdsSchema, bulkImportSchema, categorySchema, paginationQuery } from '@biz/shared';
import { and, asc, count, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { runBulk, summarize } from '../../core/bulk';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant, type Tx } from '../../core/db';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { requirePermission, requireUser, userCtx } from '../../plugins/guards';

const { categories, catalogItems } = schema;

const listQuery = paginationQuery.extend({
  /** Only categories offered for this kind (its own plus 'all'). */
  for: z.enum(CATALOG_KINDS).optional(),
  appliesTo: z.enum(['all', ...CATALOG_KINDS]).optional(),
});
const importBody = bulkImportSchema.extend({ updateExisting: z.boolean().default(false) });
type Body = z.output<typeof categorySchema>;
type Category = typeof categories.$inferSelect;

const APPLIES: Record<string, string> = { all: 'all', products: 'product', product: 'product', services: 'service', service: 'service', packages: 'package', package: 'package', '': 'all' };
const KIND_LABEL: Record<string, string> = { product: 'product', service: 'service', package: 'package' };

function present(c: Category) {
  const { deletedAt, tenantId, ...rest } = c;
  return rest;
}

const scope = (a: TenantUserContext) => and(eq(categories.tenantId, a.tenantId), isNull(categories.deletedAt));
// Written out in full: an interpolated column would render unqualified and bind to the inner table.
const usage = sql<number>`(select count(*)::int from catalog_items i where i.category_id = "categories"."id" and i.deleted_at is null)`;

async function getCategory(tx: Tx, a: TenantUserContext, id: string) {
  const [c] = await tx.select().from(categories).where(and(scope(a), eq(categories.id, id)));
  if (!c) throw notFound('Category');
  return c;
}

async function assertNameFree(tx: Tx, a: TenantUserContext, name: string, exceptId?: string) {
  const dup = await tx.select({ id: categories.id }).from(categories).where(and(scope(a), sql`lower(${categories.name}) = ${name.toLowerCase()}`, exceptId ? ne(categories.id, exceptId) : undefined));
  if (dup.length) throw conflict(`A category named ${name} already exists.`);
}

/** Narrowing a category to one kind must not strand items of other kinds that use it. */
async function assertNarrowingOk(tx: Tx, id: string, appliesTo: string) {
  if (appliesTo === 'all') return;
  const [other] = await tx
    .select({ kind: catalogItems.kind, n: count() })
    .from(catalogItems)
    .where(and(eq(catalogItems.categoryId, id), isNull(catalogItems.deletedAt), ne(catalogItems.kind, appliesTo)))
    .groupBy(catalogItems.kind)
    .limit(1);
  if (other) throw conflict(`${other.n} ${KIND_LABEL[other.kind]}(s) use this category. Move them to another category first, or keep it for all.`);
}

async function create(tx: Tx, req: FastifyRequest, a: TenantUserContext, body: Body) {
  await assertNameFree(tx, a, body.name);
  const [c] = await tx.insert(categories).values({ ...body, description: body.description ?? null, tenantId: a.tenantId }).returning();
  await audit(tx, req, { action: 'category.create', entityType: 'category', entityId: c.id, summary: `Created category ${c.name}`, after: present(c) });
  return c;
}

async function update(tx: Tx, req: FastifyRequest, a: TenantUserContext, id: string, body: Body) {
  const before = await getCategory(tx, a, id);
  await assertNameFree(tx, a, body.name, id);
  await assertNarrowingOk(tx, id, body.appliesTo);
  const [after] = await tx.update(categories).set({ ...body, description: body.description ?? null }).where(and(scope(a), eq(categories.id, id))).returning();
  await audit(tx, req, { action: 'category.update', entityType: 'category', entityId: id, summary: `Updated category ${after.name}`, before: present(before), after: present(after) });
  return after;
}

async function remove(tx: Tx, req: FastifyRequest, a: TenantUserContext, id: string) {
  const c = await getCategory(tx, a, id);
  const [{ n }] = await tx.select({ n: count() }).from(catalogItems).where(and(eq(catalogItems.categoryId, id), isNull(catalogItems.deletedAt)));
  if (n) throw conflict(`${c.name} is used by ${n} item(s). Move them to another category first.`);
  await tx.update(categories).set({ deletedAt: new Date(), status: 'inactive' }).where(eq(categories.id, id));
  // Deleted items keep no link, so the category row can be reused by name later.
  await tx.update(catalogItems).set({ categoryId: null }).where(eq(catalogItems.categoryId, id));
  await audit(tx, req, { action: 'category.delete', entityType: 'category', entityId: id, summary: `Deleted category ${c.name}`, before: present(c) });
}

export default async function categoryRoutes(app: FastifyInstance) {
  // Anyone who may view products, services or packages needs the list for filters and forms.
  const canPick = (req: FastifyRequest) => {
    const a = userCtx(req);
    return [P.categories.view, P.products.view, P.services.view, P.packages.view].some((k) => a.permissions.has(k));
  };

  app.get('/', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    if (!canPick(req)) throw forbidden();
    const q = parse(listQuery, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const s = q.search ? `%${q.search.replace(/[%_\\]/g, (ch) => '\\' + ch)}%` : null;
      const where = and(
        scope(a),
        s ? or(ilike(categories.name, s), ilike(categories.description, s)) : undefined,
        q.status ? eq(categories.status, q.status) : undefined,
        q.for ? inArray(categories.appliesTo, ['all', q.for]) : undefined,
        q.appliesTo ? eq(categories.appliesTo, q.appliesTo) : undefined,
      );
      const rows = await tx.select({ c: categories, itemCount: usage }).from(categories).where(where).orderBy(asc(categories.name)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(categories).where(where);
      return { items: rows.map((r) => ({ ...present(r.c), itemCount: r.itemCount })), total, page: q.page, pageSize: q.pageSize };
    });
  });

  app.post('/', { preHandler: [requirePermission(P.categories.create)] }, async (req, reply) => {
    const a = userCtx(req);
    const body = parse(categorySchema, req.body);
    const c = await withTenant(a.tenantId, (tx) => create(tx, req, a, body));
    reply.status(201);
    return present(c);
  });

  app.put('/:id', { preHandler: [requirePermission(P.categories.edit)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Category');
    const body = parse(categorySchema, req.body);
    return present(await withTenant(a.tenantId, (tx) => update(tx, req, a, id, body)));
  });

  app.delete('/:id', { preHandler: [requirePermission(P.categories.delete)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Category');
    await withTenant(a.tenantId, (tx) => remove(tx, req, a, id));
    return { ok: true };
  });

  app.post('/bulk-delete', { preHandler: [requirePermission(P.categories.delete)] }, async (req) => {
    const a = userCtx(req);
    const { ids } = parse(bulkIdsSchema, req.body);
    return summarize(await runBulk(a.tenantId, [...new Set(ids)], {}, async (tx, id) => {
      await remove(tx, req, a, id);
      return { id };
    }));
  });

  /** Excel import: name, appliesTo (All / Products / Services / Packages), description, status. */
  app.post('/import', { preHandler: [requirePermission(P.categories.create)] }, async (req) => {
    const a = userCtx(req);
    const body = parse(importBody, req.body);
    if (body.updateExisting && !a.permissions.has(P.categories.edit)) throw badRequest('You need permission to edit categories to update existing ones.');
    const results = await runBulk(a.tenantId, body.rows, { dryRun: body.dryRun }, async (tx, row) => {
      const raw: Record<string, unknown> = { ...row };
      for (const k of Object.keys(raw)) if (raw[k] === null) delete raw[k];
      if (raw.appliesTo !== undefined) {
        const v = APPLIES[String(raw.appliesTo).trim().toLowerCase()];
        if (!v) throw badRequest(`"Used for" must be All, Products, Services or Packages.`);
        raw.appliesTo = v;
      }
      if (typeof raw.status === 'string') raw.status = raw.status.trim().toLowerCase() || undefined;
      const item = parse(categorySchema, raw);
      if (body.updateExisting) {
        const [existing] = await tx.select({ id: categories.id, name: categories.name }).from(categories).where(and(scope(a), sql`lower(${categories.name}) = ${item.name.toLowerCase()}`));
        if (existing) {
          await update(tx, req, a, existing.id, { ...item, name: existing.name });
          return { action: 'updated', id: existing.id };
        }
      }
      const c = await create(tx, req, a, item);
      return { action: 'created', id: c.id };
    });
    return summarize(results, body.dryRun);
  });
}
