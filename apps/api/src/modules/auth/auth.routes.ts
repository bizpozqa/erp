/**
 * Authentication: company user login, platform admin login, logout, current user (/me),
 * branch switching, password change and self-service password reset.
 */
import {
  buildNavigation, changePasswordSchema, forgotPasswordSchema, loginSchema, PLATFORM_NAV,
  platformLoginSchema, resetPasswordSchema,
} from '@biz/shared';
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { loadUserAccess } from '../../core/access';
import { audit } from '../../core/audit';
import { config } from '../../core/config';
import { getDummyHash, hashPassword, randomToken, sha256, verifyPassword } from '../../core/crypto';
import { schema, withSystem, withTenant, type Tx } from '../../core/db';
import { AppError, badRequest, forbidden, unauthorized } from '../../core/errors';
import { sendMail } from '../../core/mailer';
import { assertPasswordPolicy } from '../../core/password-policy';
import { parse } from '../../core/validate';
import { clearSessionCookie, setSessionCookie } from '../../plugins/auth';
import { canAccessBranch, requireUser, userCtx } from '../../plugins/guards';
import { createSession, revokeSession, revokeUserSessions } from './session.service';

const { tenants, users, tenantSettings, loginHistory, platformUsers, sessions, passwordResetTokens } = schema;

const INVALID = 'Invalid company code, username or password.';
const RESET_MINUTES = 30;

const meta = (req: FastifyRequest) => ({ ip: req.ip, userAgent: req.headers['user-agent']?.slice(0, 300) ?? null });

async function recordLogin(tx: Tx, v: typeof loginHistory.$inferInsert) {
  await tx.insert(loginHistory).values(v);
}

export default async function authRoutes(app: FastifyInstance) {
  const loginLimit = { config: { rateLimit: { max: config.NODE_ENV === 'test' ? 1000 : 10, timeWindow: '1 minute' } } };

  // ---------------------------------------------------------------- company user login
  app.post('/login', loginLimit, async (req, reply) => {
    const body = parse(loginSchema, req.body);
    const identifier = body.identifier.toLowerCase();
    const m = meta(req);

    const tenant = await withSystem(async (tx) => {
      const [t] = await tx.select().from(tenants).where(and(sql`lower(${tenants.code}) = ${body.companyCode.toLowerCase()}`, isNull(tenants.deletedAt)));
      if (!t) await recordLogin(tx, { actorType: 'user', identifier, success: false, reason: 'unknown_company', ...m });
      return t ?? null;
    });
    if (!tenant) {
      await verifyPassword(await getDummyHash(), body.password);
      throw unauthorized(INVALID);
    }

    const result = await withTenant(tenant.id, async (tx) => {
      const [settings] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenant.id));
      const maxAttempts = settings?.maxLoginAttempts ?? 5;
      const lockoutMinutes = settings?.lockoutMinutes ?? 15;
      const [user] = await tx
        .select()
        .from(users)
        .where(and(eq(users.tenantId, tenant.id), isNull(users.deletedAt), or(eq(users.username, identifier), eq(users.email, identifier))))
        .limit(1);

      const fail = async (reason: string, message = INVALID, status = 401) => {
        await recordLogin(tx, { tenantId: tenant.id, actorType: 'user', userId: user?.id ?? null, identifier, success: false, reason, ...m });
        return { error: new AppError(status, status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN', message) };
      };

      if (!user) {
        await verifyPassword(await getDummyHash(), body.password);
        return fail('unknown_user');
      }
      if (user.lockedUntil && user.lockedUntil > new Date()) {
        return fail('locked', 'This account is temporarily locked after too many failed attempts. Try again later.', 403);
      }
      const ok = await verifyPassword(user.passwordHash, body.password);
      if (!ok) {
        const count = user.failedLoginCount + 1;
        const lock = count >= maxAttempts;
        await tx
          .update(users)
          .set({ failedLoginCount: lock ? 0 : count, lockedUntil: lock ? new Date(Date.now() + lockoutMinutes * 60_000) : null })
          .where(eq(users.id, user.id));
        return fail(lock ? 'bad_password_locked' : 'bad_password');
      }
      if (user.status !== 'active') return fail('user_inactive', 'This account is inactive. Contact your administrator.', 403);
      if (tenant.status !== 'active') {
        return fail(`company_${tenant.status}`, `This company account is ${tenant.status}. Contact the platform administrator.`, 403);
      }

      const access = await loadUserAccess(tx, user);
      if (access.restricted && !user.isOwner) {
        return fail('subscription_' + access.subscriptionStatus, `Your company's subscription is ${access.subscriptionStatus}. Ask your company owner to renew it.`, 403);
      }

      await tx.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id));
      await recordLogin(tx, { tenantId: tenant.id, actorType: 'user', userId: user.id, identifier, success: true, ...m });
      const { token } = await createSession(tx, {
        actorType: 'user',
        userId: user.id,
        tenantId: tenant.id,
        activeBranchId: access.branches[0]?.id ?? null,
        idleMinutes: settings?.sessionTimeoutMinutes ?? 480,
        ip: m.ip,
        userAgent: m.userAgent ?? undefined,
      });
      return { token };
    });
    if ('error' in result) throw result.error;
    setSessionCookie(reply, result.token);
    return { ok: true };
  });

  // ---------------------------------------------------------------- platform admin login
  app.post('/platform/login', loginLimit, async (req, reply) => {
    const body = parse(platformLoginSchema, req.body);
    const m = meta(req);
    const result = await withSystem(async (tx) => {
      const [pu] = await tx.select().from(platformUsers).where(eq(platformUsers.email, body.email));
      const fail = async (reason: string, message = 'Invalid email or password.', status = 401) => {
        await recordLogin(tx, { actorType: 'platform', platformUserId: pu?.id ?? null, identifier: body.email, success: false, reason, ...m });
        return { error: new AppError(status, 'UNAUTHORIZED', message) };
      };
      if (!pu) {
        await verifyPassword(await getDummyHash(), body.password);
        return fail('unknown_user');
      }
      if (pu.lockedUntil && pu.lockedUntil > new Date()) return fail('locked', 'Account temporarily locked. Try again later.', 403);
      if (!(await verifyPassword(pu.passwordHash, body.password))) {
        const count = pu.failedLoginCount + 1;
        const lock = count >= 5;
        await tx.update(platformUsers).set({ failedLoginCount: lock ? 0 : count, lockedUntil: lock ? new Date(Date.now() + 15 * 60_000) : null }).where(eq(platformUsers.id, pu.id));
        return fail('bad_password');
      }
      if (pu.status !== 'active') return fail('user_inactive', 'This account is inactive.', 403);
      await tx.update(platformUsers).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(platformUsers.id, pu.id));
      await recordLogin(tx, { actorType: 'platform', platformUserId: pu.id, identifier: body.email, success: true, ...m });
      const { token } = await createSession(tx, { actorType: 'platform', platformUserId: pu.id, idleMinutes: 120, ip: m.ip, userAgent: m.userAgent ?? undefined });
      return { token };
    });
    if ('error' in result) throw result.error;
    setSessionCookie(reply, result.token);
    return { ok: true };
  });

  // ---------------------------------------------------------------- logout
  app.post('/logout', async (req, reply) => {
    if (req.auth) {
      const a = req.auth;
      if (a.kind === 'user') await withTenant(a.tenantId, (tx) => revokeSession(tx, a.sessionId));
      else await withSystem((tx) => revokeSession(tx, a.sessionId));
    }
    clearSessionCookie(reply);
    return { ok: true };
  });

  // ---------------------------------------------------------------- current user
  app.get('/me', async (req) => {
    const a = req.auth;
    if (!a) throw unauthorized();
    if (a.kind === 'platform') {
      return {
        kind: 'platform',
        csrfToken: a.csrfToken,
        user: a.user,
        permissions: [...a.permissions],
        navigation: PLATFORM_NAV,
      };
    }
    return {
      kind: 'user',
      csrfToken: a.csrfToken,
      user: a.user,
      tenant: a.tenant,
      permissions: [...a.permissions],
      enabledModules: [...a.enabledModules],
      branches: a.branches,
      allBranches: a.allBranches,
      activeBranchId: a.activeBranchId,
      subscriptionStatus: a.subscriptionStatus,
      restricted: a.restricted,
      navigation: buildNavigation({ permissions: a.permissions, enabledModules: a.enabledModules }),
    };
  });

  // ---------------------------------------------------------------- branch switch
  app.post('/switch-branch', { preHandler: [requireUser] }, async (req) => {
    const a = userCtx(req);
    const { branchId } = (req.body ?? {}) as { branchId?: string };
    if (typeof branchId !== 'string' || !a.branches.some((b) => b.id === branchId) || !canAccessBranch(a, branchId)) {
      throw forbidden('You do not have access to that branch.');
    }
    await withTenant(a.tenantId, async (tx) => {
      await tx.update(sessions).set({ activeBranchId: branchId }).where(eq(sessions.id, a.sessionId));
      a.activeBranchId = branchId;
      await audit(tx, req, { action: 'session.switch_branch', entityType: 'branch', entityId: branchId, summary: 'Switched active branch' });
    });
    return { ok: true, activeBranchId: branchId };
  });

  // ---------------------------------------------------------------- change own password
  app.post('/change-password', async (req) => {
    const a = req.auth;
    if (!a) throw unauthorized();
    const body = parse(changePasswordSchema, req.body);
    if (a.kind === 'platform') {
      await withSystem(async (tx) => {
        const [pu] = await tx.select().from(platformUsers).where(eq(platformUsers.id, a.platformUserId));
        if (!(await verifyPassword(pu.passwordHash, body.currentPassword))) throw badRequest('Current password is incorrect.', { fields: { currentPassword: 'Incorrect password' } });
        await tx.update(platformUsers).set({ passwordHash: await hashPassword(body.newPassword) }).where(eq(platformUsers.id, pu.id));
        await audit(tx, req, { action: 'auth.change_password', entityType: 'platform_user', entityId: pu.id, summary: 'Changed own password' });
      });
      return { ok: true };
    }
    await withTenant(a.tenantId, async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, a.userId));
      const [settings] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, a.tenantId));
      if (!(await verifyPassword(user.passwordHash, body.currentPassword))) throw badRequest('Current password is incorrect.', { fields: { currentPassword: 'Incorrect password' } });
      if (body.currentPassword === body.newPassword) throw badRequest('Choose a new password different from the current one.', { fields: { newPassword: 'Must be different' } });
      if (settings) assertPasswordPolicy(body.newPassword, settings, 'newPassword');
      await tx
        .update(users)
        .set({ passwordHash: await hashPassword(body.newPassword), mustChangePassword: false, passwordChangedAt: new Date() })
        .where(eq(users.id, user.id));
      // Sign out every other device.
      await revokeUserSessions(tx, user.id, a.sessionId);
      await audit(tx, req, { action: 'auth.change_password', entityType: 'user', entityId: user.id, summary: 'Changed own password' });
    });
    return { ok: true };
  });

  // ---------------------------------------------------------------- forgot / reset password
  // Always answers the same way, so it never reveals whether an account exists.
  app.post('/forgot-password', loginLimit, async (req) => {
    const body = parse(forgotPasswordSchema, req.body);
    const expiresAt = new Date(Date.now() + RESET_MINUTES * 60_000);
    // One email per matching account. On the public site (PUBLIC_SITE), leaving the company code
    // empty sends a link for every company account with this email, so owners who forgot their
    // code can reset. Otherwise an empty code means platform staff only, as before.
    const links: { to: string; token: string; companyCode: string | null }[] = [];

    await withSystem(async (tx) => {
      if (!body.companyCode && !config.PUBLIC_SITE) {
        const [pu] = await tx.select().from(platformUsers).where(and(eq(platformUsers.email, body.email), eq(platformUsers.status, 'active')));
        if (pu) {
          const token = randomToken(32);
          await tx.insert(passwordResetTokens).values({ actorType: 'platform', platformUserId: pu.id, tokenHash: sha256(token), expiresAt });
          links.push({ to: pu.email, token, companyCode: null });
        }
        return;
      }
      const where = and(
        eq(users.email, body.email), isNull(users.deletedAt), eq(users.status, 'active'), isNull(tenants.deletedAt),
        body.companyCode ? sql`lower(${tenants.code}) = ${body.companyCode.toLowerCase()}` : undefined,
      );
      const matches = await tx.select({ user: users, code: tenants.code }).from(users).innerJoin(tenants, eq(tenants.id, users.tenantId)).where(where).limit(10);
      for (const m of matches) {
        const token = randomToken(32);
        await tx.insert(passwordResetTokens).values({ actorType: 'user', userId: m.user.id, tenantId: m.user.tenantId, tokenHash: sha256(token), expiresAt });
        links.push({ to: m.user.email!, token, companyCode: m.code });
      }
      if (!body.companyCode) {
        const [pu] = await tx.select().from(platformUsers).where(and(eq(platformUsers.email, body.email), eq(platformUsers.status, 'active')));
        if (pu) {
          const token = randomToken(32);
          await tx.insert(passwordResetTokens).values({ actorType: 'platform', platformUserId: pu.id, tokenHash: sha256(token), expiresAt });
          links.push({ to: pu.email, token, companyCode: null });
        }
      }
    });
    for (const l of links) {
      await sendMail({
        to: l.to,
        subject: 'Reset your password',
        text: `${l.companyCode ? `Company code: ${l.companyCode}\n\n` : ''}Use this link within ${RESET_MINUTES} minutes to set a new password:\n${config.APP_URL}/reset-password?token=${l.token}\n\nIf you did not ask for this, ignore this email.`,
      });
    }
    return { ok: true, message: 'If that account exists, a reset link has been sent to its email address.' };
  });

  app.post('/reset-password', loginLimit, async (req) => {
    const body = parse(resetPasswordSchema, req.body);
    const invalid = () => badRequest('This reset link is invalid or has expired. Request a new one.');
    const record = await withSystem(async (tx) => {
      const [r] = await tx
        .select()
        .from(passwordResetTokens)
        .where(and(eq(passwordResetTokens.tokenHash, sha256(body.token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())));
      if (!r) return null;
      // Mark used first: a token works exactly once.
      await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, r.id));
      return r;
    });
    if (!record) throw invalid();
    const newHash = await hashPassword(body.newPassword);
    if (record.actorType === 'platform') {
      await withSystem(async (tx) => {
        await tx.update(platformUsers).set({ passwordHash: newHash, failedLoginCount: 0, lockedUntil: null }).where(eq(platformUsers.id, record.platformUserId!));
        await tx.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.platformUserId, record.platformUserId!), isNull(sessions.revokedAt)));
      });
    } else {
      await withTenant(record.tenantId!, async (tx) => {
        const [settings] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, record.tenantId!));
        if (settings) assertPasswordPolicy(body.newPassword, settings, 'newPassword');
        await tx
          .update(users)
          .set({ passwordHash: newHash, failedLoginCount: 0, lockedUntil: null, mustChangePassword: false, passwordChangedAt: new Date() })
          .where(eq(users.id, record.userId!));
        await revokeUserSessions(tx, record.userId!);
        await tx.insert(schema.auditLogs).values({
          tenantId: record.tenantId, actorType: 'user', actorId: record.userId, action: 'auth.reset_password',
          entityType: 'user', entityId: record.userId, summary: 'Password reset by email link', ip: req.ip,
        });
      });
    }
    return { ok: true };
  });
}
