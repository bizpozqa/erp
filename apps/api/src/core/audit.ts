/** Audit and system logging helpers. */
import type { FastifyRequest } from 'fastify';
import { schema, withSystem, type Tx } from './db';
import { diff } from './diff';

export interface AuditEntry {
  action: string; // e.g. 'branch.create'
  entityType: string; // e.g. 'branch'
  entityId?: string | null;
  summary: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  /** Override tenant (platform actions on a tenant). Defaults to the actor's tenant. */
  tenantId?: string | null;
}

/** Writes an audit row in the SAME transaction as the change it describes. */
export async function audit(tx: Tx, req: FastifyRequest, e: AuditEntry) {
  const a = req.auth;
  const changes = e.before || e.after ? diff(e.before, e.after) : null;
  await tx.insert(schema.auditLogs).values({
    tenantId: e.tenantId !== undefined ? e.tenantId : a?.kind === 'user' ? a.tenantId : null,
    branchId: a?.kind === 'user' ? a.activeBranchId : null,
    actorType: a?.kind ?? 'system',
    actorId: a?.user.id ?? null,
    actorName: a?.user.fullName ?? 'System',
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId ?? null,
    summary: e.summary,
    changes: changes && Object.keys(changes).length ? changes : null,
    ip: req.ip,
    userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
  });
}

export async function systemLog(level: 'info' | 'warn' | 'error', source: string, message: string, context?: unknown, tenantId?: string | null) {
  try {
    await withSystem((tx) =>
      tx.insert(schema.systemLogs).values({ level, source, message: message.slice(0, 2000), context: (context ?? null) as never, tenantId: tenantId ?? null }),
    );
  } catch (err) {
    console.error('Failed to write system log', err);
  }
}
