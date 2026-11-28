/** In-app notifications for the signed-in tenant user. */
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { schema, withTenant } from '../../core/db';
import { idParam } from '../../core/validate';
import { requireUser, userCtx } from '../../plugins/guards';

const { notifications, notificationReads } = schema;

export default async function notificationRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const mine = and(
        or(eq(notifications.tenantId, a.tenantId), and(isNull(notifications.tenantId), eq(notifications.audience, 'tenants'))),
        or(isNull(notifications.userId), eq(notifications.userId, a.userId)),
      );
      const items = await tx
        .select({
          id: notifications.id, title: notifications.title, body: notifications.body, link: notifications.link, createdAt: notifications.createdAt,
          read: sql<boolean>`exists (select 1 from notification_reads r where r.notification_id = ${notifications.id} and r.reader_id = ${a.userId})`,
        })
        .from(notifications)
        .where(mine)
        .orderBy(desc(notifications.createdAt))
        .limit(30);
      return { items, unread: items.filter((i) => !i.read).length };
    });
  });

  app.post('/:id/read', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    const id = idParam((req.params as any).id, 'Notification');
    await withTenant(a.tenantId, async (tx) => {
      const [n] = await tx.select({ id: notifications.id }).from(notifications).where(eq(notifications.id, id));
      if (n) await tx.insert(notificationReads).values({ notificationId: id, readerId: a.userId, tenantId: a.tenantId }).onConflictDoNothing();
    });
    return { ok: true };
  });

  app.post('/read-all', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    await withTenant(a.tenantId, async (tx) => {
      await tx.execute(sql`
        insert into notification_reads (notification_id, reader_id, tenant_id)
        select n.id, ${a.userId}, ${a.tenantId} from notifications n
        where (n.tenant_id = ${a.tenantId} or (n.tenant_id is null and n.audience = 'tenants'))
          and (n.user_id is null or n.user_id = ${a.userId})
        on conflict do nothing`);
    });
    return { ok: true };
  });
}
