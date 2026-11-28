/** The signed-in user's own profile. */
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { schema, withTenant } from '../../core/db';
import { saveImage } from '../../core/uploads';
import { parse } from '../../core/validate';
import { requireUser, userCtx } from '../../plugins/guards';
import { presentUser } from '../users/users.service';

const body = z.object({ fullName: z.string().trim().min(2).max(150), phone: z.string().trim().max(40).nullable().optional() });

export default async function profileRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const [u] = await tx.select().from(schema.users).where(eq(schema.users.id, a.userId));
      const logins = await tx.select().from(schema.loginHistory).where(eq(schema.loginHistory.userId, a.userId)).orderBy(desc(schema.loginHistory.createdAt)).limit(10);
      return { ...presentUser(u), branches: a.branches, recentLogins: logins };
    });
  });
  app.put('/', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    const b = parse(body, req.body);
    return withTenant(a.tenantId, async (tx) => {
      const [before] = await tx.select().from(schema.users).where(eq(schema.users.id, a.userId));
      const [after] = await tx.update(schema.users).set({ fullName: b.fullName, phone: b.phone ?? null }).where(eq(schema.users.id, a.userId)).returning();
      await audit(tx, req, { action: 'profile.update', entityType: 'user', entityId: a.userId, summary: 'Updated own profile', before: presentUser(before), after: presentUser(after) });
      return presentUser(after);
    });
  });
  app.post('/avatar', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    const url = await saveImage(await req.file());
    return withTenant(a.tenantId, async (tx) => {
      await tx.update(schema.users).set({ avatarUrl: url }).where(eq(schema.users.id, a.userId));
      return { avatarUrl: url };
    });
  });
}
