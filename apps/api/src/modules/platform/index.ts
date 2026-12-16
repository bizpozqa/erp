/**
 * Platform (SaaS owner) API. All routes require a platform session and run in system
 * context, because platform staff legitimately work across tenants.
 */
import type { FastifyInstance } from 'fastify';
import platformApps from './apps.routes';
import platformDashboard from './dashboard.routes';
import platformLogs from './logs.routes';
import platformPlans from './plans.routes';
import platformSettings from './settings.routes';
import platformSubscriptions from './subscriptions.routes';
import platformTenants from './tenants.routes';
import platformUsers from './users.routes';

export default async function platformRoutes(app: FastifyInstance) {
  await app.register(platformDashboard, { prefix: '/dashboard' });
  await app.register(platformTenants, { prefix: '/tenants' });
  await app.register(platformPlans, { prefix: '/plans' });
  await app.register(platformApps, { prefix: '/apps' });
  await app.register(platformSubscriptions, { prefix: '/subscriptions' });
  await app.register(platformUsers, { prefix: '/users' });
  await app.register(platformSettings, { prefix: '/settings' });
  await app.register(platformLogs);
}
