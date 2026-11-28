/** Company audit logs and login history (read-only). */
import { P, paginationQuery } from '@biz/shared';
import { and, count, desc, eq, gte, ilike, lte, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { schema, withTenant } from '../../core/db';
import { parse } from '../../core/validate';
import { requirePermission, userCtx } from '../../plugins/guards';

const { auditLogs, loginHistory, users } = schema;

const q = paginationQuery.extend({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  entityType: z.string().max(50).optional(),
});

export default async function activityRoutes(app: FastifyInstance) {
  app.get('/audit', { preHandler: [requirePermission(P.audit.view)] }, async (req) => {
    const a = userCtx(req);
    const p = parse(q, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const where = and(
        eq(auditLogs.tenantId, a.tenantId),
        p.search ? or(ilike(auditLogs.summary, `%${p.search}%`), ilike(auditLogs.actorName, `%${p.search}%`), ilike(auditLogs.action, `%${p.search}%`)) : undefined,
        p.entityType ? eq(auditLogs.entityType, p.entityType) : undefined,
        p.from ? gte(auditLogs.createdAt, new Date(p.from)) : undefined,
        p.to ? lte(auditLogs.createdAt, new Date(`${p.to}T23:59:59.999Z`)) : undefined,
      );
      const items = await tx.select().from(auditLogs).where(where).orderBy(desc(auditLogs.createdAt)).limit(p.pageSize).offset((p.page - 1) * p.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(auditLogs).where(where);
      return { items, total, page: p.page, pageSize: p.pageSize };
    });
  });

  app.get('/logins', { preHandler: [requirePermission(P.loginHistory.view)] }, async (req) => {
    const a = userCtx(req);
    const p = parse(q, req.query);
    return withTenant(a.tenantId, async (tx) => {
      const where = and(
        eq(loginHistory.tenantId, a.tenantId),
        p.search ? or(ilike(loginHistory.identifier, `%${p.search}%`), ilike(users.fullName, `%${p.search}%`)) : undefined,
        p.status === 'success' ? eq(loginHistory.success, true) : p.status === 'failed' ? eq(loginHistory.success, false) : undefined,
        p.from ? gte(loginHistory.createdAt, new Date(p.from)) : undefined,
        p.to ? lte(loginHistory.createdAt, new Date(`${p.to}T23:59:59.999Z`)) : undefined,
      );
      const items = await tx
        .select({ id: loginHistory.id, identifier: loginHistory.identifier, success: loginHistory.success, reason: loginHistory.reason, ip: loginHistory.ip, userAgent: loginHistory.userAgent, createdAt: loginHistory.createdAt, userId: loginHistory.userId, fullName: users.fullName })
        .from(loginHistory)
        .leftJoin(users, eq(users.id, loginHistory.userId))
        .where(where)
        .orderBy(desc(loginHistory.createdAt))
        .limit(p.pageSize)
        .offset((p.page - 1) * p.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(loginHistory).leftJoin(users, eq(users.id, loginHistory.userId)).where(where);
      return { items, total, page: p.page, pageSize: p.pageSize };
    });
  });
}
