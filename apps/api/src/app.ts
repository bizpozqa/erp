/**
 * Builds the Fastify application. Each core area is a plugin registered under /api/<area>.
 * Future business modules register their routes the same way (see docs/ADDING_A_MODULE.md).
 */
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { systemLog } from './core/audit';
import { config, isProd } from './core/config';
import { startup } from './core/startup';
import { AppError } from './core/errors';
import activityRoutes from './modules/activity/activity.routes';
import authRoutes from './modules/auth/auth.routes';
import branchRoutes from './modules/branches/branches.routes';
import companyRoutes from './modules/company/company.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import moduleRoutes from './modules/modules/modules.routes';
import notificationRoutes from './modules/notifications/notifications.routes';
import platformRoutes from './modules/platform';
import profileRoutes from './modules/profile/profile.routes';
import roleRoutes from './modules/roles/roles.routes';
import settingsRoutes from './modules/settings/settings.routes';
import subscriptionRoutes from './modules/subscription/subscription.routes';
import supportRoutes from './modules/support/support.routes';
import catalogRoutes from './modules/masters/catalog.routes';
import categoryRoutes from './modules/masters/categories.routes';
import paymentTypeRoutes from './modules/masters/payment-types.routes';
import posRoutes from './modules/pos/pos.routes';
import reportRoutes from './modules/pos/reports.routes';
import userRoutes from './modules/users/users.routes';
import authPlugin from './plugins/auth';
import csrfPlugin from './plugins/csrf';

export interface BuildOptions {
  /** While this returns false, every request gets 503 (used while the database is being prepared). */
  isReady?: () => boolean;
}

export async function buildApp(opts: BuildOptions = {}) {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: isProd ? 'info' : 'warn' },
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  if (opts.isReady) {
    const isReady = opts.isReady;
    // Only the API waits for the database. Pages and assets are served right away, and the web
    // app retries API calls that get STARTING.
    app.addHook('onRequest', async (req, reply) => {
      if (isReady() || !req.url.startsWith('/api/') || req.url.startsWith('/api/health')) return;
      reply.header('retry-after', '5');
      return reply.status(503).send({ error: { code: 'STARTING', message: 'The app is starting. Try again in a few seconds.' } });
    });
  }

  await app.register(helmet, {
    contentSecurityPolicy: isProd
      ? { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'blob:'], styleSrc: ["'self'", "'unsafe-inline'"], scriptSrc: ["'self'"] } }
      : false,
  });
  // gzip/brotli for JSON and the web bundle (the main script is ~0.5 MB uncompressed).
  await app.register(compress, { global: true, threshold: 1024 });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
  await app.register(authPlugin);
  await app.register(csrfPlugin);

  app.setErrorHandler(async (err: any, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err.statusCode === 429) {
      return reply.status(429).send({ error: { code: 'RATE_LIMIT', message: 'Too many attempts. Please wait a minute and try again.' } });
    }
    if (err.code === '23505') {
      return reply.status(409).send({ error: { code: 'CONFLICT', message: 'A record with the same unique value already exists.' } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: 'BAD_REQUEST', message: err.message } });
    }
    req.log.error(err);
    await systemLog('error', 'api', err.message ?? 'Unhandled error', { url: req.url, method: req.method, stack: isProd ? undefined : err.stack });
    return reply.status(500).send({ error: { code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' } });
  });

  app.get('/api/health', async (_req, reply) => {
    if (!opts.isReady || opts.isReady()) return { ok: true };
    reply.header('cache-control', 'no-store');
    return reply.status(503).send({ ok: false, phase: startup.phase, attempt: startup.attempt, lastError: startup.lastError, startedAt: startup.startedAt });
  });
  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(profileRoutes, { prefix: '/api/profile' });
  await app.register(dashboardRoutes, { prefix: '/api/dashboard' });
  await app.register(companyRoutes, { prefix: '/api/company' });
  await app.register(branchRoutes, { prefix: '/api/branches' });
  await app.register(userRoutes, { prefix: '/api/users' });
  await app.register(categoryRoutes, { prefix: '/api/categories' });
  await app.register(paymentTypeRoutes, { prefix: '/api/payment-types' });
  await app.register(posRoutes, { prefix: '/api/pos' });
  await app.register(reportRoutes, { prefix: '/api/pos/reports' });
  await app.register(catalogRoutes, { prefix: '/api/products', kind: 'product' });
  await app.register(catalogRoutes, { prefix: '/api/services', kind: 'service' });
  await app.register(catalogRoutes, { prefix: '/api/packages', kind: 'package' });
  await app.register(roleRoutes, { prefix: '/api/roles' });
  await app.register(moduleRoutes, { prefix: '/api/modules' });
  await app.register(settingsRoutes, { prefix: '/api/settings' });
  await app.register(subscriptionRoutes, { prefix: '/api/subscription' });
  await app.register(activityRoutes, { prefix: '/api/activity' });
  await app.register(notificationRoutes, { prefix: '/api/notifications' });
  await app.register(supportRoutes, { prefix: '/api/support' });
  await app.register(platformRoutes, { prefix: '/api/platform' });

  // Uploaded images (logos, avatars). File names are random UUIDs.
  const uploads = path.resolve(config.STORAGE_DIR, 'uploads');
  fs.mkdirSync(uploads, { recursive: true });
  await app.register(fastifyStatic, { root: uploads, prefix: '/uploads/', decorateReply: false });

  // In production the API also serves the built web app.
  // Defaults to the monorepo's apps/web/dist next to the built API (apps/api/dist).
  const webDist = config.WEB_DIST_DIR
    ? path.resolve(config.WEB_DIST_DIR)
    : isProd
      ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist')
      : null;
  if (webDist && fs.existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      wildcard: true,
      // Vite puts a content hash in every file name under /assets/, so browsers can keep them.
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.header('cache-control', 'public, max-age=31536000, immutable');
        else res.header('cache-control', 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.' } });
      return reply.sendFile('index.html', webDist);
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.' } }));
  }

  return app;
}
