/**
 * Master data: products, services and packages. One plugin, registered once per kind:
 *   /api/products, /api/services, /api/packages
 * Each has list + search, get, create, update, delete, bulk delete and Excel import.
 */
import {
  P, bulkIdsSchema, bulkImportSchema, catalogItemSchema, formatComponents, paginationQuery, parseComponents,
  type CatalogKind,
} from '@biz/shared';
import { and, asc, count, desc, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { runBulk, summarize } from '../../core/bulk';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant, type Tx } from '../../core/db';
import { badRequest, conflict, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';

const { catalogItems, packageItems, categories, itemStock } = schema;

const META: Record<CatalogKind, { label: string; perms: Record<'view' | 'create' | 'edit' | 'delete' | 'export', string> }> = {
  product: { label: 'Product', perms: P.products },
  service: { label: 'Service', perms: P.services },
  package: { label: 'Package', perms: P.packages },
};

const listQuery = paginationQuery.extend({ categoryId: z.string().uuid().optional() });
const importBody = bulkImportSchema.extend({ updateExisting: z.boolean().default(false) });

type Item = typeof catalogItems.$inferSelect;
type Body = z.output<typeof catalogItemSchema>;

/** Fields that do not apply to a kind are always stored empty. */
function valuesFor(kind: CatalogKind, b: Body) {
  return {
    code: b.code,
    name: b.name,
    categoryId: b.categoryId,
    description: b.description ?? null,
    unit: kind === 'product' ? b.unit ?? null : null,
    price: String(b.price),
    cost: b.cost === null ? null : String(b.cost),
    taxRate: String(b.taxRate),
    barcode: kind === 'product' ? b.barcode ?? null : null,
    durationMinutes: kind === 'service' ? b.durationMinutes : null,
    validityDays: kind === 'package' ? b.validityDays : null,
    commissionType: kind === 'service' ? b.commissionType : null,
    commissionValue: kind === 'service' && b.commissionValue !== null ? String(b.commissionValue) : null,
    openPrice: kind === 'service' ? b.openPrice : false,
    favorite: kind === 'service' ? b.favorite : false,
    status: b.status,
  };
}

function present(i: Item, extra: { category?: string | null; stock?: string | null; components?: { code: string; name: string; quantity: string; itemId: string }[] } = {}) {
  const { deletedAt, tenantId, ...rest } = i;
  const { components, category, stock } = extra;
  return {
    ...rest,
    ...(category !== undefined ? { category } : {}),
    ...(stock !== undefined ? { stock: stock === null ? null : Number(stock) } : {}),
    ...(components ? { components, componentsText: formatComponents(components) } : {}),
  };
}

async function componentsOf(tx: Tx, packageIds: string[]) {
  if (!packageIds.length) return new Map<string, { code: string; name: string; quantity: string; itemId: string }[]>();
  const rows = await tx
    .select({ packageId: packageItems.packageId, itemId: packageItems.itemId, quantity: packageItems.quantity, code: catalogItems.code, name: catalogItems.name })
    .from(packageItems)
    .innerJoin(catalogItems, eq(catalogItems.id, packageItems.itemId))
    .where(inArray(packageItems.packageId, packageIds))
    .orderBy(asc(packageItems.position));
  const map = new Map<string, { code: string; name: string; quantity: string; itemId: string }[]>();
  for (const r of rows) {
    const list = map.get(r.packageId) ?? [];
    list.push({ code: r.code, name: r.name, quantity: r.quantity, itemId: r.itemId });
    map.set(r.packageId, list);
  }
  return map;
}

export default async function catalogRoutes(app: FastifyInstance, opts: { kind: CatalogKind }) {
  const kind = opts.kind;
  const { label, perms } = META[kind];
  const lower = label.toLowerCase();
  const scope = (a: TenantUserContext) => and(eq(catalogItems.tenantId, a.tenantId), eq(catalogItems.kind, kind), isNull(catalogItems.deletedAt));

  async function getItem(tx: Tx, a: TenantUserContext, id: string) {
    const [i] = await tx.select().from(catalogItems).where(and(scope(a), eq(catalogItems.id, id)));
    if (!i) throw notFound(label);
    return i;
  }

  /** Resolves "BP01:2"-style components to products/services of this company. */
  async function resolveComponents(tx: Tx, a: TenantUserContext, comps: Body['components']) {
    if (kind !== 'package' || !comps.length) return [];
    const codes = comps.map((c) => c.code.toLowerCase());
    if (new Set(codes).size !== codes.length) throw badRequest('An item is listed twice in this package.', { fields: { components: 'Each item may appear only once' } });
    const found = await tx
      .select({ id: catalogItems.id, code: catalogItems.code, kind: catalogItems.kind })
      .from(catalogItems)
      .where(and(eq(catalogItems.tenantId, a.tenantId), isNull(catalogItems.deletedAt), inArray(catalogItems.kind, ['product', 'service']), inArray(sql`lower(${catalogItems.code})`, codes)));
    // A product and a service may share a code; the product wins.
    found.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'product' ? 1 : -1));
    const byCode = new Map(found.map((f) => [f.code.toLowerCase(), f.id]));
    const missing = comps.filter((c) => !byCode.has(c.code.toLowerCase())).map((c) => c.code);
    if (missing.length) throw badRequest(`Unknown product or service code: ${missing.join(', ')}`, { fields: { components: `Unknown code: ${missing.join(', ')}` } });
    return comps.map((c, position) => ({ itemId: byCode.get(c.code.toLowerCase())!, quantity: String(c.quantity), position }));
  }

  /** The category must be one of this company's active categories offered for this kind. */
  async function assertCategory(tx: Tx, a: TenantUserContext, categoryId: string | null) {
    if (!categoryId) return;
    const [c] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.tenantId, a.tenantId), eq(categories.id, categoryId), isNull(categories.deletedAt), inArray(categories.appliesTo, ['all', kind])));
    if (!c) throw badRequest('Choose a category from the list.', { fields: { categoryId: 'Unknown category' } });
  }

  async function assertCodeFree(tx: Tx, a: TenantUserContext, code: string, exceptId?: string) {
    const dup = await tx
      .select({ id: catalogItems.id })
      .from(catalogItems)
      .where(and(scope(a), sql`lower(${catalogItems.code}) = ${code.toLowerCase()}`, exceptId ? ne(catalogItems.id, exceptId) : undefined));
    if (dup.length) throw conflict(`Another ${lower} already uses the code ${code}.`);
  }

  /** Sets the product's stock in the user's current branch (products only; null = leave as is). */
  async function setStock(tx: Tx, a: TenantUserContext, itemId: string, stock: number | null) {
    if (kind !== 'product' || stock === null) return;
    if (!a.activeBranchId) throw badRequest('Choose a branch at the top of the page to set stock.', { fields: { stock: 'Choose a branch first' } });
    await tx
      .insert(itemStock)
      .values({ tenantId: a.tenantId, branchId: a.activeBranchId, itemId, quantity: String(stock) })
      .onConflictDoUpdate({ target: [itemStock.branchId, itemStock.itemId], set: { quantity: String(stock), updatedAt: new Date() } });
  }

  /** Stock of these items in the user's current branch (missing = not tracked). */
  async function stockOf(tx: Tx, a: TenantUserContext, ids: string[]) {
    if (kind !== 'product' || !a.activeBranchId || !ids.length) return new Map<string, string>();
    const rows = await tx.select({ itemId: itemStock.itemId, quantity: itemStock.quantity }).from(itemStock)
      .where(and(eq(itemStock.tenantId, a.tenantId), eq(itemStock.branchId, a.activeBranchId), inArray(itemStock.itemId, ids)));
    return new Map(rows.map((r) => [r.itemId, r.quantity]));
  }

  async function create(tx: Tx, req: FastifyRequest, a: TenantUserContext, body: Body) {
    await assertCodeFree(tx, a, body.code);
    await assertCategory(tx, a, body.categoryId);
    const comps = await resolveComponents(tx, a, body.components);
    const [i] = await tx.insert(catalogItems).values({ ...valuesFor(kind, body), tenantId: a.tenantId, kind }).returning();
    if (comps.length) await tx.insert(packageItems).values(comps.map((c) => ({ ...c, tenantId: a.tenantId, packageId: i.id })));
    await setStock(tx, a, i.id, body.stock);
    await audit(tx, req, { action: `${kind}.create`, entityType: kind, entityId: i.id, summary: `Created ${lower} ${i.code} ${i.name}`, after: present(i) });
    return i;
  }

  async function update(tx: Tx, req: FastifyRequest, a: TenantUserContext, id: string, body: Body) {
    const before = await getItem(tx, a, id);
    await assertCodeFree(tx, a, body.code, id);
    if (body.categoryId !== before.categoryId) await assertCategory(tx, a, body.categoryId);
    const comps = await resolveComponents(tx, a, body.components);
    const [after] = await tx.update(catalogItems).set(valuesFor(kind, body)).where(and(scope(a), eq(catalogItems.id, id))).returning();
    if (kind === 'package') {
      await tx.delete(packageItems).where(eq(packageItems.packageId, id));
      if (comps.length) await tx.insert(packageItems).values(comps.map((c) => ({ ...c, tenantId: a.tenantId, packageId: id })));
    }
    await setStock(tx, a, id, body.stock);
    await audit(tx, req, { action: `${kind}.update`, entityType: kind, entityId: id, summary: `Updated ${lower} ${after.code} ${after.name}`, before: present(before), after: present(after) });
    return after;
  }

  async function remove(tx: Tx, req: FastifyRequest, a: TenantUserContext, id: string) {
    const i = await getItem(tx, a, id);
    if (kind !== 'package') {
      const used = await tx
        .select({ code: catalogItems.code })
        .from(packageItems)
        .innerJoin(catalogItems, eq(catalogItems.id, packageItems.packageId))
        .where(and(eq(packageItems.itemId, id), isNull(catalogItems.deletedAt)))
        .limit(3);
      if (used.length) throw conflict(`${i.code} is part of package ${used.map((u) => u.code).join(', ')}. Remove it from the package first.`);
    }
    await tx.update(catalogItems).set({ deletedAt: new Date(), status: 'inactive' }).where(eq(catalogItems.id, id));
    if (kind === 'package') await tx.delete(packageItems).where(eq(packageItems.packageId, id));
    await audit(tx, req, { action: `${kind}.delete`, entityType: kind, entityId: id, summary: `Deleted ${lower} ${i.code} ${i.name}`, before: present(i) });
    return i;
  }

  app.get('/', { preHandler: [requirePermission(perms.view)] }, async (req) => {
    const a = userCtx(req);
    const q = parse(listQuery, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const s = q.search ? `%${q.search.replace(/[%_\\]/g, (c) => '\\' + c)}%` : null;
      const where = and(
        scope(a),
        s ? or(ilike(catalogItems.code, s), ilike(catalogItems.name, s), ilike(categories.name, s), ilike(catalogItems.barcode, s), ilike(catalogItems.description, s)) : undefined,
        q.status ? eq(catalogItems.status, q.status) : undefined,
        q.categoryId ? eq(catalogItems.categoryId, q.categoryId) : undefined,
      );
      const rows = await tx
        .select({ item: catalogItems, category: categories.name })
        .from(catalogItems)
        .leftJoin(categories, eq(categories.id, catalogItems.categoryId))
        .where(where)
        // Favorite services first.
        .orderBy(desc(catalogItems.favorite), asc(catalogItems.code))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(catalogItems).leftJoin(categories, eq(categories.id, catalogItems.categoryId)).where(where);
      const comps = kind === 'package' ? await componentsOf(tx, rows.map((r) => r.item.id)) : null;
      const stock = await stockOf(tx, a, rows.map((r) => r.item.id));
      return {
        items: rows.map((r) => present(r.item, {
          category: r.category,
          components: comps ? comps.get(r.item.id) ?? [] : undefined,
          stock: kind === 'product' ? stock.get(r.item.id) ?? null : undefined,
        })),
        total, page: q.page, pageSize: q.pageSize,
      };
    });
  });

  app.get('/:id', { preHandler: [requirePermission(perms.view)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, label);
    return withTenant(a.tenantId, async (tx) => {
      const i = await getItem(tx, a, id);
      const comps = kind === 'package' ? (await componentsOf(tx, [id])).get(id) ?? [] : undefined;
      const [c] = i.categoryId ? await tx.select({ name: categories.name }).from(categories).where(eq(categories.id, i.categoryId)) : [];
      const stock = kind === 'product' ? (await stockOf(tx, a, [id])).get(id) ?? null : undefined;
      return present(i, { category: c?.name ?? null, components: comps, stock });
    });
  });

  app.post('/', { preHandler: [requirePermission(perms.create)] }, async (req, reply) => {
    const a = userCtx(req);
    const body = parse(catalogItemSchema, req.body);
    const i = await withTenant(a.tenantId, (tx) => create(tx, req, a, body));
    reply.status(201);
    return present(i);
  });

  app.put('/:id', { preHandler: [requirePermission(perms.edit)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, label);
    const body = parse(catalogItemSchema, req.body);
    return present(await withTenant(a.tenantId, (tx) => update(tx, req, a, id, body)));
  });

  app.delete('/:id', { preHandler: [requirePermission(perms.delete)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, label);
    await withTenant(a.tenantId, (tx) => remove(tx, req, a, id));
    return { ok: true };
  });

  app.post('/bulk-delete', { preHandler: [requirePermission(perms.delete)] }, async (req) => {
    const a = userCtx(req);
    const { ids } = parse(bulkIdsSchema, req.body);
    const results = await runBulk(a.tenantId, [...new Set(ids)], {}, async (tx, id) => {
      await remove(tx, req, a, id);
      return { id };
    });
    return summarize(results);
  });

  /**
   * Excel import. Each row is an object keyed by field name (code, name, price, …). `category`
   * is a category name; packages may send `components` as text like "BP01:1; SV01:2". With
   * updateExisting, a row whose code already exists updates that record instead of failing.
   */
  app.post('/import', { preHandler: [requirePermission(perms.create)] }, async (req) => {
    const a = userCtx(req);
    const body = parse(importBody, req.body);
    if (body.updateExisting && !a.permissions.has(perms.edit)) throw badRequest(`You need permission to edit ${lower}s to update existing ones.`);
    const cats = await withTenant(a.tenantId, (tx) =>
      tx.select({ id: categories.id, name: categories.name }).from(categories)
        .where(and(eq(categories.tenantId, a.tenantId), isNull(categories.deletedAt), inArray(categories.appliesTo, ['all', kind]))));
    const catByName = new Map(cats.map((c) => [c.name.trim().toLowerCase(), c.id]));
    const results = await runBulk(a.tenantId, body.rows, { dryRun: body.dryRun }, async (tx, row) => {
      const raw: Record<string, unknown> = { ...row };
      // The sheet names the category; it must already exist (Masters > Categories).
      const catName = raw.category === null || raw.category === undefined ? '' : String(raw.category).trim();
      delete raw.category;
      if (catName) {
        const cid = catByName.get(catName.toLowerCase());
        if (!cid) throw badRequest(`Unknown category "${catName}". Add it in the Categories tab first.`);
        raw.categoryId = cid;
      }
      if (typeof raw.components === 'string') raw.components = parseComponents(raw.components);
      if (typeof raw.status === 'string') raw.status = raw.status.trim().toLowerCase() || undefined;
      for (const k of Object.keys(raw)) if (raw[k] === null) delete raw[k];
      const item = parse(catalogItemSchema, raw);
      if (body.updateExisting) {
        const [existing] = await tx.select({ id: catalogItems.id, code: catalogItems.code }).from(catalogItems).where(and(scope(a), sql`lower(${catalogItems.code}) = ${item.code.toLowerCase()}`));
        if (existing) {
          await update(tx, req, a, existing.id, { ...item, code: existing.code });
          return { action: 'updated', id: existing.id };
        }
      }
      const created = await create(tx, req, a, item);
      return { action: 'created', id: created.id };
    });
    return summarize(results, body.dryRun);
  });
}
