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

export default fp(async (app: FastifyInstance) => {
  // Runs after the auth plugin's preHandler (registered later).
  app.addHook('preHandler', async (req) => {
    if (SAFE.has(req.method) || !req.url.startsWith('/api/')) return;
    if (req.auth) {
      const header = req.headers[CSRF_HEADER];
      if (typeof header !== 'string' || !safeEqual(header, req.auth.csrfToken)) {
        throw forbidden('Your session security token is missing or out of date. Refresh the page and try again.');
      }
    } else if (!req.headers['x-requested-with']) {
      throw forbidden('Missing request header.');
    }
  });
});
