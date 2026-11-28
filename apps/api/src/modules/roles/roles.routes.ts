/** Role management with a dynamic permission matrix built from the module registry. */
import { CORE_MODULE_KEY, MODULES, P, roleSchema } from '@biz/shared';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { audit } from '../../core/audit';
import type { TenantUserContext } from '../../core/context';
import { schema, withTenant, type Tx } from '../../core/db';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';

const { roles, rolePermissions, userRoles, permissions } = schema;

async function getRole(tx: Tx, a: TenantUserContext, id: string) {
  const [r] = await tx.select().from(roles).where(and(eq(roles.tenantId, a.tenantId), eq(roles.id, id), isNull(roles.deletedAt)));
  if (!r) throw notFound('Role');
  return r;
}

/** Valid keys only; a non-owner can only grant permissions they hold. */
async function cleanPermissions(tx: Tx, a: TenantUserContext, keys: string[]) {
  const uniq = [...new Set(keys)];
  if (!uniq.length) return [];
  const found = await tx.select({ key: permissions.key }).from(permissions).where(inArray(permissions.key, uniq));
  if (found.length !== uniq.length) throw badRequest('Unknown permission in the list.');
  if (!a.user.isOwner) {
    const extra = uniq.filter((k) => !a.permissions.has(k));
    if (extra.length) throw forbidden('You cannot grant permissions you do not have yourself.');
  }
  return uniq;
}

export default async function roleRoutes(app: FastifyInstance) {
  /** Permission catalog grouped by module, limited to modules the company can use. */
  app.get('/permissions', { preHandler: [requirePermission(P.roles.view)] }, async (req) => {
    const a = userCtx(req);
    return {
      modules: MODULES.filter((m) => m.key === CORE_MODULE_KEY || a.enabledModules.has(m.key)).map((m) => ({
        key: m.key,
        name: m.name,
        groups: Object.values(
          m.permissions.reduce<Record<string, { name: string; permissions: { key: string; action: string; label: string; special: boolean }[] }>>((acc, p) => {
            (acc[p.group] ??= { name: p.group, permissions: [] }).permissions.push({ key: p.key, action: p.action, label: p.label, special: !!p.special });
            return acc;
          }, {}),
        ),
      })),
    };
  });

  app.get('/', { preHandler: [requirePermission(P.roles.view)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const items = await tx
        .select({
          id: roles.id, name: roles.name, description: roles.description, isTemplate: roles.isTemplate, updatedAt: roles.updatedAt,
          userCount: sql<number>`(select count(*)::int from user_roles ur join users u on u.id = ur.user_id where ur.role_id = ${roles.id} and u.deleted_at is null)`,
          permissionCount: sql<number>`(select count(*)::int from role_permissions rp where rp.role_id = ${roles.id})`,
        })
        .from(roles)
        .where(and(eq(roles.tenantId, a.tenantId), isNull(roles.deletedAt)))
        .orderBy(asc(roles.name));
      return { items, total: items.length };
    });
  });

  app.get('/:id', { preHandler: [requirePermission(P.roles.view)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Role');
    return withTenant(a.tenantId, async (tx) => {
      const r = await getRole(tx, a, id);
      const perms = await tx.select({ key: rolePermissions.permissionKey }).from(rolePermissions).where(eq(rolePermissions.roleId, id));
      return { ...r, permissions: perms.map((p) => p.key) };
    });
  });

  app.post('/', { preHandler: [requirePermission(P.roles.create)] }, async (req, reply) => {
    const a = userCtx(req);
    const body = parse(roleSchema, req.body);
    const created = await withTenant(a.tenantId, async (tx) => {
      const dup = await tx.select({ id: roles.id }).from(roles).where(and(eq(roles.tenantId, a.tenantId), isNull(roles.deletedAt), sql`lower(${roles.name}) = ${body.name.toLowerCase()}`));
      if (dup.length) throw conflict('A role with this name already exists.');
      const keys = await cleanPermissions(tx, a, body.permissions);
      const [r] = await tx.insert(roles).values({ tenantId: a.tenantId, name: body.name, description: body.description }).returning();
      if (keys.length) await tx.insert(rolePermissions).values(keys.map((permissionKey) => ({ tenantId: a.tenantId, roleId: r.id, permissionKey })));
      await audit(tx, req, { action: 'role.create', entityType: 'role', entityId: r.id, summary: `Created role ${r.name}`, after: { name: r.name, permissions: keys } });
      return { ...r, permissions: keys };
    });
    reply.status(201);
    return created;
  });

  app.put('/:id', { preHandler: [requirePermission(P.roles.edit)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Role');
    const body = parse(roleSchema, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const before = await getRole(tx, a, id);
      // Editing a role you hold yourself could escalate your own access.
      if (!a.user.isOwner) {
        const mine = await tx.select().from(userRoles).where(and(eq(userRoles.userId, a.userId), eq(userRoles.roleId, id)));
        if (mine.length) throw forbidden('You cannot edit a role assigned to yourself.');
      }
      const dup = await tx.select({ id: roles.id }).from(roles).where(and(eq(roles.tenantId, a.tenantId), isNull(roles.deletedAt), sql`lower(${roles.name}) = ${body.name.toLowerCase()}`, sql`${roles.id} <> ${id}`));
      if (dup.length) throw conflict('A role with this name already exists.');
      const beforePerms = (await tx.select({ key: rolePermissions.permissionKey }).from(rolePermissions).where(eq(rolePermissions.roleId, id))).map((p) => p.key);
      const keys = await cleanPermissions(tx, a, body.permissions);
      // Restricted actors also cannot remove permissions they do not hold.
      if (!a.user.isOwner && beforePerms.some((k) => !keys.includes(k) && !a.permissions.has(k))) {
        throw forbidden('You cannot remove permissions you do not have yourself.');
      }
      const [after] = await tx.update(roles).set({ name: body.name, description: body.description }).where(eq(roles.id, id)).returning();
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, id));
      if (keys.length) await tx.insert(rolePermissions).values(keys.map((permissionKey) => ({ tenantId: a.tenantId, roleId: id, permissionKey })));
      await audit(tx, req, {
        action: 'role.update', entityType: 'role', entityId: id, summary: `Updated role ${after.name}`,
        before: { name: before.name, description: before.description, permissions: beforePerms.sort() },
        after: { name: after.name, description: after.description, permissions: [...keys].sort() },
      });
      return { ...after, permissions: keys };
    });
  });

  app.delete('/:id', { preHandler: [requirePermission(P.roles.delete)] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Role');
    return withTenant(a.tenantId, async (tx) => {
      const r = await getRole(tx, a, id);
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(userRoles).innerJoin(schema.users, eq(schema.users.id, userRoles.userId)).where(and(eq(userRoles.roleId, id), isNull(schema.users.deletedAt)));
      if (n > 0) throw conflict(`This role is assigned to ${n} user(s). Remove it from them first.`);
      await tx.update(roles).set({ deletedAt: new Date() }).where(eq(roles.id, id));
      await tx.delete(userRoles).where(eq(userRoles.roleId, id));
      await audit(tx, req, { action: 'role.delete', entityType: 'role', entityId: id, summary: `Deleted role ${r.name}` });
      return { ok: true };
    });
  });
}
