/** System logs, audit logs (all tenants), login history, notifications and support requests. */
import { PLATFORM_PERMISSIONS as PP, notificationSchema, paginationQuery } from '@biz/shared';
import { and, count, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { schema, withSystem } from '../../core/db';
import { notFound } from '../../core/errors';
import { idParam, parse } from '../../core/validate';
import { platformCtx, requirePlatformPermission } from '../../plugins/guards';

const { systemLogs, auditLogs, loginHistory, tenants, notifications, supportRequests, users } = schema;
const q = paginationQuery.extend({ tenantId: z.string().uuid().optional(), level: z.string().max(10).optional() });

export default async function platformLogs(app: FastifyInstance) {
  app.get('/system-logs', { preHandler: [requirePlatformPermission(PP.logsView)] }, async (req) => {
    const p = parse(q, req.query);
    return withSystem(async (tx) => {
      const where = and(p.level ? eq(systemLogs.level, p.level) : undefined, p.search ? or(ilike(systemLogs.message, `%${p.search}%`), ilike(systemLogs.source, `%${p.search}%`)) : undefined);
      const items = await tx.select().from(systemLogs).where(where).orderBy(desc(systemLogs.createdAt)).limit(p.pageSize).offset((p.page - 1) * p.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(systemLogs).where(where);
      return { items, total, page: p.page, pageSize: p.pageSize };
    });
  });

  app.get('/audit', { preHandler: [requirePlatformPermission(PP.auditView)] }, async (req) => {
    const p = parse(q, req.query);
    return withSystem(async (tx) => {
      const where = and(
        p.tenantId ? eq(auditLogs.tenantId, p.tenantId) : undefined,
        p.status === 'platform' ? eq(auditLogs.actorType, 'platform') : undefined,
        p.search ? or(ilike(auditLogs.summary, `%${p.search}%`), ilike(auditLogs.actorName, `%${p.search}%`), ilike(auditLogs.action, `%${p.search}%`)) : undefined,
      );
      const items = await tx.select({ log: auditLogs, tenantName: tenants.name }).from(auditLogs).leftJoin(tenants, eq(tenants.id, auditLogs.tenantId)).where(where).orderBy(desc(auditLogs.createdAt)).limit(p.pageSize).offset((p.page - 1) * p.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(auditLogs).where(where);
      return { items: items.map((i) => ({ ...i.log, tenantName: i.tenantName })), total, page: p.page, pageSize: p.pageSize };
    });
  });

  app.get('/logins', { preHandler: [requirePlatformPermission(PP.auditView)] }, async (req) => {
    const p = parse(q, req.query);
    return withSystem(async (tx) => {
      const where = and(
        p.tenantId ? eq(loginHistory.tenantId, p.tenantId) : undefined,
        p.status === 'failed' ? eq(loginHistory.success, false) : p.status === 'success' ? eq(loginHistory.success, true) : undefined,
        p.search ? ilike(loginHistory.identifier, `%${p.search}%`) : undefined,
      );
      const items = await tx.select({ log: loginHistory, tenantName: tenants.name }).from(loginHistory).leftJoin(tenants, eq(tenants.id, loginHistory.tenantId)).where(where).orderBy(desc(loginHistory.createdAt)).limit(p.pageSize).offset((p.page - 1) * p.pageSize);
      const [{ total }] = await tx.select({ total: count() }).from(loginHistory).where(where);
      return { items: items.map((i) => ({ ...i.log, tenantName: i.tenantName })), total, page: p.page, pageSize: p.pageSize };
    });
  });

  // System notifications: platform -> one company or every company.
  app.get('/notifications', { preHandler: [requirePlatformPermission(PP.notificationsSend)] }, async () =>
    withSystem(async (tx) => {
      const sent = await tx.select({ n: notifications, tenantName: tenants.name }).from(notifications).leftJoin(tenants, eq(tenants.id, notifications.tenantId)).where(eq(notifications.audience, 'tenants')).orderBy(desc(notifications.createdAt)).limit(50);
      const inbox = await tx.select().from(notifications).where(eq(notifications.audience, 'platform')).orderBy(desc(notifications.createdAt)).limit(30);
      return { sent: sent.map((s) => ({ ...s.n, tenantName: s.tenantName })), inbox };
    }),
  );
  app.post('/notifications', { preHandler: [requirePlatformPermission(PP.notificationsSend)] }, async (req, reply) => {
    const body = parse(notificationSchema, req.body);
    const row = await withSystem(async (tx) => {
      if (body.tenantId) {
        const [t] = await tx.select().from(tenants).where(and(eq(tenants.id, body.tenantId), isNull(tenants.deletedAt)));
        if (!t) throw notFound('Company');
      }
      const [n] = await tx.insert(notifications).values({ tenantId: body.tenantId ?? null, audience: 'tenants', title: body.title, body: body.body, createdBy: platformCtx(req).user.fullName }).returning();
      await audit(tx, req, { action: 'notification.send', entityType: 'notification', entityId: n.id, summary: `Sent notification "${n.title}"`, tenantId: null });
      return n;
    });
    reply.status(201);
    return row;
  });

  app.get('/support', { preHandler: [requirePlatformPermission(PP.supportView)] }, async () =>
    withSystem(async (tx) => {
      const rows = await tx
        .select({ r: supportRequests, tenantName: tenants.name, userName: users.fullName })
        .from(supportRequests)
        .innerJoin(tenants, eq(tenants.id, supportRequests.tenantId))
        .leftJoin(users, eq(users.id, supportRequests.userId))
        .orderBy(desc(supportRequests.createdAt))
        .limit(100);
      return { items: rows.map((x) => ({ ...x.r, tenantName: x.tenantName, userName: x.userName })) };
    }),
  );
  app.patch('/support/:id', { preHandler: [requirePlatformPermission(PP.supportView)] }, async (req) => {
    const id = idParam((req.params as any).id, 'Request');
    const { status } = parse(z.object({ status: z.enum(['open', 'in_progress', 'resolved']) }), req.body);
    return withSystem(async (tx) => {
      const [r] = await tx.update(supportRequests).set({ status }).where(eq(supportRequests.id, id)).returning();
      if (!r) throw notFound('Request');
      return r;
    });
  });
}
