/**
 * Route guards. Every protected route declares one of these in its preHandler, e.g.
 *
 *   app.get('/', { preHandler: [requirePermission(P.branches.view)] }, handler)
 *
 * Frontend checks are only for display; these are the real enforcement.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PlatformUserContext, TenantUserContext } from '../core/context';
import { forbidden, unauthorized } from '../core/errors';

type Handler = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

/** Routes a user who must change their password may still call. */
const PASSWORD_CHANGE_ALLOWED = ['/api/auth/me', '/api/auth/logout', '/api/auth/change-password'];

export const requireUser: Handler = async (req) => {
  if (!req.auth) throw unauthorized();
  if (req.auth.kind !== 'user') throw forbidden('This area is for company users.');
  if (req.auth.user.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.includes(req.routeOptions.url ?? '')) {
    throw forbidden('Please change your password to continue.');
  }
};

export const requirePlatform: Handler = async (req) => {
  if (!req.auth) throw unauthorized();
  if (req.auth.kind !== 'platform') throw forbidden('This area is for platform administrators.');
};

/** Tenant user holding ALL of the given permissions. */
export function requirePermission(...keys: string[]): Handler {
  return async (req, reply) => {
    await requireUser(req, reply);
    const a = req.auth as TenantUserContext;
    if (!keys.every((k) => a.permissions.has(k))) throw forbidden();
  };
}

/** Tenant user holding AT LEAST ONE of the given permissions. */
export function requireAnyPermission(...keys: string[]): Handler {
  return async (req, reply) => {
    await requireUser(req, reply);
    const a = req.auth as TenantUserContext;
    if (!keys.some((k) => a.permissions.has(k))) throw forbidden();
  };
}

export function requirePlatformPermission(...keys: string[]): Handler {
  return async (req, reply) => {
    await requirePlatform(req, reply);
    const a = req.auth as PlatformUserContext;
    if (!keys.every((k) => a.permissions.has(k))) throw forbidden();
  };
}

/** Typed accessors for handlers that already ran a guard. */
export const userCtx = (req: FastifyRequest) => req.auth as TenantUserContext;
export const platformCtx = (req: FastifyRequest) => req.auth as PlatformUserContext;

/** Can this user see/manage a given branch? */
export function canAccessBranch(a: TenantUserContext, branchId: string) {
  return a.allBranches || a.branches.some((b) => b.id === branchId);
}
