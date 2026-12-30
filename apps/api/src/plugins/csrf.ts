/**
 * CSRF protection for every state-changing API request:
 *  - Signed-in requests must echo the session's CSRF token in the X-CSRF-Token header.
 *  - Anonymous requests (login, password reset) must send X-Requested-With, a custom header
 *    that a cross-site form cannot set without a CORS preflight (which this API never grants).
 * Session cookies are also SameSite=Lax.
 */
import { CSRF_HEADER } from '@biz/shared';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { safeEqual } from '../core/crypto';
import { forbidden } from '../core/errors';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Forms for people who are not signed in (sign in, password reset, public site). They never act
 * on the current session, so they only need the anonymous check. Without this, being signed in
 * in another tab (e.g. the platform admin) made these forms fail with "security token" errors.
 */
const ANONYMOUS_ROUTES = new Set([
  '/api/auth/login',
  '/api/auth/platform/login',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
]);
const isAnonymousRoute = (url: string) => ANONYMOUS_ROUTES.has(url) || url.startsWith('/api/public/');

export default fp(async (app: FastifyInstance) => {
  // Runs after the auth plugin's preHandler (registered later).
  app.addHook('preHandler', async (req) => {
    if (SAFE.has(req.method) || !req.url.startsWith('/api/')) return;
    const route = req.routeOptions.url ?? '';
    if (req.auth && !isAnonymousRoute(route)) {
      const header = req.headers[CSRF_HEADER];
      if (typeof header !== 'string' || !safeEqual(header, req.auth.csrfToken)) {
        throw forbidden('Your session security token is missing or out of date. Refresh the page and try again.');
      }
    } else if (!req.headers['x-requested-with']) {
      throw forbidden('Missing request header.');
    }
  });
});
