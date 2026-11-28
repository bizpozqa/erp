/** Global user management: every tenant user across companies, plus platform staff. */
import { PLATFORM_PERMISSIONS as PP, PLATFORM_ROLES, paginationQuery, userStatusSchema } from '@biz/shared';
import { and, asc, count, eq, ilike, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { hashPassword } from '../../core/crypto';
import { schema, withSystem } from '../../core/db';
import { conflict, forbidden, notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { platformCtx, requirePlatformPermission } from '../../plugins/guards';
import { revokeUserSessions } from '../auth/session.service';

const { users, tenants, platformUsers } = schema;
const listQ = paginationQuery.extend({ tenantId: z.string().uuid().optional() });
const platformUserSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(Object.keys(PLATFORM_ROLES) as [string, ...string[]]),
  password: z.string().min(10).max(128),
});

export default async function platformUsersRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePlatformPermission(PP.usersView)] }, async (req) => {
    const q = parse(listQ, req.query);
    return withSystem(async (tx) => {
      const where = and(
        isNull(users.deletedAt),
        q.tenantId ? eq(users.tenantId, q.tenantId) : undefined,
        q.status ? eq(users.status, q.status) : undefined,
        q.search ? or(ilike(users.fullName, `%${q.search}%`), ilike(users.email, `%${q.search}%`), ilike(users.username, `%${q.search}%`)) : undefined,
      );
      const items = await tx
        .select({ id: users.id, fullName: users.fullName, username: users.username, email: users.email, status: users.status, isOwner: users.isOwner, lastLoginAt: users.lastLoginAt, createdAt: users.createdAt, tenantId: users.tenantId, tenantName: tenants.name, tenantCode: tenants.code })
        .from(users)
        .innerJoin(tenants, eq(tenants.id, users.tenantId))
        .where(where)
        .orderBy(asc(tenants.name), asc(users.fullName))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(users).where(where);
      return { items, total, page: q.page, pageSize: q.pageSize };
    });
  });

  app.patch('/:id/status', { preHandler: [requirePlatformPermission(PP.usersManage)] }, async (req) => {
    const id = idParam((req.params as any).id, 'User');
    const { status } = parse(userStatusSchema, req.body);
    return withSystem(async (tx) => {
      const [u] = await tx.select().from(users).where(and(eq(users.id, id), isNull(users.deletedAt)));
      if (!u) throw notFound('User');
      await tx.update(users).set({ status, lockedUntil: null, failedLoginCount: 0 }).where(eq(users.id, id));
      if (status === 'inactive') await revokeUserSessions(tx, id);
      await audit(tx, req, { action: `user.${status === 'active' ? 'activate' : 'deactivate'}`, entityType: 'user', entityId: id, tenantId: u.tenantId, summary: `Platform set ${u.fullName} to ${status}` });
      return { ok: true };
    });
  });

  // Platform staff
  app.get('/platform', { preHandler: [requirePlatformPermission(PP.usersView)] }, async () =>
    withSystem(async (tx) => ({
      items: await tx
        .select({ id: platformUsers.id, fullName: platformUsers.fullName, email: platformUsers.email, role: platformUsers.role, status: platformUsers.status, lastLoginAt: platformUsers.lastLoginAt, createdAt: platformUsers.createdAt })
        .from(platformUsers)
        .orderBy(asc(platformUsers.fullName)),
    })),
  );

  app.post('/platform', { preHandler: [requirePlatformPermission(PP.usersManage)] }, async (req, reply) => {
    const body = parse(platformUserSchema, req.body);
    const row = await withSystem(async (tx) => {
      const dup = await tx.select().from(platformUsers).where(eq(platformUsers.email, body.email));
      if (dup.length) throw conflict('That email is already used.');
      const [pu] = await tx.insert(platformUsers).values({ fullName: body.fullName, email: body.email, role: body.role, passwordHash: await hashPassword(body.password) }).returning({ id: platformUsers.id, fullName: platformUsers.fullName, email: platformUsers.email, role: platformUsers.role });
      await audit(tx, req, { action: 'platform_user.create', entityType: 'platform_user', entityId: pu.id, summary: `Created platform user ${pu.fullName}`, tenantId: null });
      return pu;
    });
    reply.status(201);
    return row;
  });

  app.patch('/platform/:id/status', { preHandler: [requirePlatformPermission(PP.usersManage)] }, async (req) => {
    const id = idParam((req.params as any).id, 'User');
    const { status } = parse(userStatusSchema, req.body);
    if (id === platformCtx(req).platformUserId) throw forbidden('You cannot change your own status.');
    return withSystem(async (tx) => {
      const [pu] = await tx.update(platformUsers).set({ status }).where(eq(platformUsers.id, id)).returning();
      if (!pu) throw notFound('User');
      if (status === 'inactive') await tx.update(schema.sessions).set({ revokedAt: new Date() }).where(and(eq(schema.sessions.platformUserId, id), isNull(schema.sessions.revokedAt)));
      await audit(tx, req, { action: 'platform_user.status', entityType: 'platform_user', entityId: id, summary: `Set platform user ${pu.fullName} to ${status}`, tenantId: null });
      return { ok: true };
    });
  });
}
