import { PLATFORM_PERMISSIONS as PP } from '@biz/shared';
import { desc, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { schema, withSystem } from '../../core/db';
import { requirePlatformPermission } from '../../plugins/guards';

export default async function platformDashboard(app: FastifyInstance) {
  app.get('/', { preHandler: [requirePlatformPermission(PP.dashboard)] }, async () =>
    withSystem(async (tx) => {
      const [c] = (await tx.execute(sql`
        select
          (select count(*)::int from tenants where deleted_at is null) as "totalCompanies",
          (select count(*)::int from tenants where deleted_at is null and status = 'active') as "activeCompanies",
          (select count(*)::int from tenants where deleted_at is null and status = 'suspended') as "suspendedCompanies",
          (select count(*)::int from tenants where deleted_at is null and status = 'inactive') as "inactiveCompanies",
          (select count(*)::int from users where deleted_at is null) as "totalUsers",
          (select count(*)::int from subscriptions where is_current and (
             (status = 'active' and current_period_end >= now()) or (status = 'trial' and coalesce(trial_ends_at, current_period_end) >= now()))) as "activeSubscriptions",
          (select count(*)::int from subscriptions where is_current and status = 'trial' and coalesce(trial_ends_at, current_period_end) >= now()) as "trialSubscriptions",
          (select count(*)::int from subscriptions where is_current and (status = 'expired'
             or (status = 'active' and current_period_end < now()) or (status = 'trial' and coalesce(trial_ends_at, current_period_end) < now()))) as "expiredSubscriptions"
      `)).rows as any[];
      const recentTenants = await tx
        .select({ id: schema.tenants.id, name: schema.tenants.name, code: schema.tenants.code, status: schema.tenants.status, createdAt: schema.tenants.createdAt })
        .from(schema.tenants).orderBy(desc(schema.tenants.createdAt)).limit(5);
      const growth = (await tx.execute(sql`
        select to_char(m, 'YYYY-MM') as month,
          (select count(*)::int from tenants t where t.deleted_at is null and date_trunc('month', t.registered_at) = m) as count
        from generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') m order by m`)).rows;
      return { cards: c, recentTenants, growth };
    }),
  );
}
