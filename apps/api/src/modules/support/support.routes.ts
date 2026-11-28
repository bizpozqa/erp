/** Company users can ask the platform team for help. */
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { schema, withTenant } from '../../core/db';
import { parse } from '../../core/validate';
import { requireUser, userCtx } from '../../plugins/guards';

const body = z.object({ subject: z.string().trim().min(3).max(150), message: z.string().trim().min(5).max(5000) });

export default async function supportRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => ({
      items: await tx.select().from(schema.supportRequests).where(eq(schema.supportRequests.tenantId, a.tenantId)).orderBy(desc(schema.supportRequests.createdAt)).limit(50),
    }));
  });
  app.post('/', { preHandler: [requireUser] }, async (req, reply) => {
    const a = userCtx(req);
    const b = parse(body, req.body);
    const row = await withTenant(a.tenantId, async (tx) => {
      const [r] = await tx.insert(schema.supportRequests).values({ ...b, tenantId: a.tenantId, userId: a.userId }).returning();
      await tx.insert(schema.notifications).values({ audience: 'platform', title: `Support request from ${a.tenant.name}`, body: b.subject, link: '/admin/support', tenantId: a.tenantId });
      await audit(tx, req, { action: 'support.create', entityType: 'support_request', entityId: r.id, summary: `Asked for support: ${b.subject}` });
      return r;
    });
    reply.status(201);
    return row;
  });
}
