/**
 * Resolves the session cookie into req.auth on every request, re-checking account and
 * company status each time (so a suspension or deactivation takes effect immediately).
 */
import { PLATFORM_ROLES, type PlatformRole } from '@biz/shared';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { loadUserAccess } from '../core/access';
import { config } from '../core/config';
import type { AuthContext } from '../core/context';
import { sha256 } from '../core/crypto';
import { schema, withSystem, withTenant } from '../core/db';
import { SESSION_COOKIE } from '../modules/auth/session.service';

const { sessions, users, tenants, platformUsers, tenantSettings } = schema;

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.COOKIE_SECURE,
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
}
export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

async function resolve(req: FastifyRequest): Promise<AuthContext | null> {
  const token = req.cookies[SESSION_COOKIE];
  if (!token || token.length > 200) return null;
  const now = new Date();

  // 1. Find the session (system context: tenant unknown until the session is read).
  const session = await withSystem(async (tx) => {
    const [s] = await tx
      .select()
      .from(sessions)
      .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, now), gt(sessions.idleExpiresAt, now)))
      .limit(1);
    return s ?? null;
  });
  if (!session) return null;

  if (session.actorType === 'platform') {
    return withSystem(async (tx) => {
      const [pu] = await tx.select().from(platformUsers).where(eq(platformUsers.id, session.platformUserId!));
      if (!pu || pu.status !== 'active') return null;
      await touch(tx, session.id, session.lastSeenAt, 120);
      const role = PLATFORM_ROLES[pu.role as PlatformRole] ?? { permissions: [] };
      return {
        kind: 'platform',
        sessionId: session.id,
        csrfToken: session.csrfToken,
        platformUserId: pu.id,
        user: { id: pu.id, fullName: pu.fullName, email: pu.email, role: pu.role },
        permissions: new Set(role.permissions),
      } satisfies AuthContext;
    });
  }

  // 2. Tenant user: everything below runs under the tenant's RLS context.
  const tenantId = session.tenantId!;
  return withTenant(tenantId, async (tx) => {
    const [row] = await tx
      .select({ user: users, tenant: tenants, settings: tenantSettings })
      .from(users)
      .innerJoin(tenants, eq(tenants.id, users.tenantId))
      .leftJoin(tenantSettings, eq(tenantSettings.tenantId, users.tenantId))
      .where(and(eq(users.id, session.userId!), isNull(users.deletedAt), isNull(tenants.deletedAt)));
    if (!row) return null;
    const { user, tenant, settings } = row;
    if (user.status !== 'active' || tenant.status !== 'active') return null;
    if (user.lockedUntil && user.lockedUntil > now) return null;

    const access = await loadUserAccess(tx, user);
    if (access.restricted && !user.isOwner) return null;

    // Active branch must still be one the user may access; otherwise fall back.
    let activeBranchId = session.activeBranchId;
    if (!access.branches.some((b) => b.id === activeBranchId)) {
      activeBranchId = access.branches[0]?.id ?? null;
      await tx.update(sessions).set({ activeBranchId }).where(eq(sessions.id, session.id));
    }
    await touch(tx, session.id, session.lastSeenAt, settings?.sessionTimeoutMinutes ?? 480);

    return {
      kind: 'user',
      sessionId: session.id,
      csrfToken: session.csrfToken,
      tenantId,
      userId: user.id,
      user: {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        avatarUrl: user.avatarUrl,
        isOwner: user.isOwner,
        mustChangePassword: user.mustChangePassword,
      },
      tenant: {
        id: tenant.id,
        name: tenant.name,
        code: tenant.code,
        logoUrl: tenant.logoUrl,
        status: tenant.status,
        currency: tenant.currency,
        timezone: tenant.timezone,
      },
      ...access,
      activeBranchId,
    } satisfies AuthContext;
  });
}

/** Slides the idle timeout forward, at most once a minute to limit writes. */
async function touch(tx: Parameters<Parameters<typeof withSystem>[0]>[0], id: string, lastSeen: Date, idleMinutes: number) {
  if (Date.now() - lastSeen.getTime() < 60_000) return;
  const now = Date.now();
  await tx
    .update(sessions)
    .set({ lastSeenAt: new Date(now), idleExpiresAt: new Date(now + idleMinutes * 60_000) })
    .where(eq(sessions.id, id));
}

export default fp(async (app: FastifyInstance) => {
  app.decorateRequest('auth', null);
  app.addHook('preHandler', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    req.auth = await resolve(req);
  });
});
