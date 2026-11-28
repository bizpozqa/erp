/**
 * Server-side sessions. The browser only holds a random token in an httpOnly cookie;
 * the database stores its SHA-256 hash. Sessions have an idle timeout (tenant security
 * setting) and an absolute lifetime, and can be revoked at any time.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { randomToken, sha256 } from '../../core/crypto';
import { schema, type Tx } from '../../core/db';

export const SESSION_COOKIE = 'biz_sid';
const ABSOLUTE_HOURS = 24 * 7;

export interface NewSession {
  actorType: 'user' | 'platform';
  userId?: string | null;
  platformUserId?: string | null;
  tenantId?: string | null;
  activeBranchId?: string | null;
  ip?: string;
  userAgent?: string;
  idleMinutes: number;
}

export async function createSession(tx: Tx, s: NewSession) {
  const token = randomToken(32);
  const now = Date.now();
  const [row] = await tx
    .insert(schema.sessions)
    .values({
      tokenHash: sha256(token),
      actorType: s.actorType,
      userId: s.userId ?? null,
      platformUserId: s.platformUserId ?? null,
      tenantId: s.tenantId ?? null,
      activeBranchId: s.activeBranchId ?? null,
      csrfToken: randomToken(24),
      ip: s.ip ?? null,
      userAgent: s.userAgent?.slice(0, 300) ?? null,
      idleExpiresAt: new Date(now + s.idleMinutes * 60_000),
      expiresAt: new Date(now + ABSOLUTE_HOURS * 3_600_000),
    })
    .returning();
  return { token, session: row };
}

export async function revokeSession(tx: Tx, sessionId: string) {
  await tx.update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.id, sessionId));
}

/** Revokes every live session of a tenant user (deactivation, password reset, role change). */
export async function revokeUserSessions(tx: Tx, userId: string, exceptSessionId?: string) {
  const rows = await tx
    .update(schema.sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt)))
    .returning({ id: schema.sessions.id });
  if (exceptSessionId && rows.some((r) => r.id === exceptSessionId)) {
    await tx.update(schema.sessions).set({ revokedAt: null }).where(eq(schema.sessions.id, exceptSessionId));
  }
}

/** Revokes every session of a tenant (suspension / deactivation). Must run in system context. */
export async function revokeTenantSessions(tx: Tx, tenantId: string) {
  await tx
    .update(schema.sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.sessions.tenantId, tenantId), isNull(schema.sessions.revokedAt)));
}
