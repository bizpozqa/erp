/**
 * Company dashboard. Counts respect the user's branch scope: a branch manager sees numbers
 * for their branches only.
 */
import { P } from '@biz/shared';
import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { schema, withTenant } from '../../core/db';
import { requirePermission, userCtx } from '../../plugins/guards';
import { userScope } from '../users/users.service';

const { branches, users, auditLogs } = schema;

export default async function dashboardRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePermission(P.dashboard.view)] }, async (req) => {
    const a = userCtx(req);
    return withTenant(a.tenantId, async (tx) => {
      const branchIds = a.branches.map((b) => b.id);
      const branchWhere = and(eq(branches.tenantId, a.tenantId), isNull(branches.deletedAt), a.allBranches ? undefined : branchIds.length ? inArray(branches.id, branchIds) : sql`false`);
      const [{ totalBranches }] = await tx.select({ totalBranches: count() }).from(branches).where(branchWhere);
      const [{ activeBranches }] = await tx.select({ activeBranches: count() }).from(branches).where(and(branchWhere, eq(branches.status, 'active')));
      const [{ totalUsers }] = await tx.select({ totalUsers: count() }).from(users).where(userScope(a));
      const [{ activeUsers }] = await tx.select({ activeUsers: count() }).from(users).where(and(userScope(a), eq(users.status, 'active')));

      const canSeeAudit = a.permissions.has(P.audit.view);
      const recent = canSeeAudit
        ? await tx.select({ id: auditLogs.id, summary: auditLogs.summary, actorName: auditLogs.actorName, createdAt: auditLogs.createdAt, action: auditLogs.action })
            .from(auditLogs).where(eq(auditLogs.tenantId, a.tenantId)).orderBy(desc(auditLogs.createdAt)).limit(8)
        : [];
      const logins = a.permissions.has(P.loginHistory.view)
        ? ((await tx.execute(sql`
            select to_char(d::date, 'YYYY-MM-DD') as day,
              (select count(*)::int from login_history l where l.tenant_id = ${a.tenantId} and l.success and l.created_at::date = d::date) as count
            from generate_series(current_date - 13, current_date, interval '1 day') d order by d`)).rows as { day: string; count: number }[])
        : null;

      return {
        cards: {
          totalBranches, activeBranches, totalUsers, activeUsers,
          activeModules: [...a.enabledModules].length,
          subscriptionStatus: a.subscriptionStatus,
        },
        recentActivity: recent,
        loginsByDay: logins,
      };
    });
  });
}
