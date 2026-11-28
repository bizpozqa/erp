/**
 * Cross-cutting tables used by both the platform and tenants. tenant_id is NULL for
 * platform-level rows; tenant rows are isolated by RLS like any tenant table.
 */
import { index, jsonb, pgTable, text, boolean, uniqueIndex, uuid, primaryKey } from 'drizzle-orm/pg-core';
import { createdAt, id, ts } from './common';
import { platformUsers } from './platform';
import { tenants, users } from './tenant';

export const sessions = pgTable('sessions', {
  id: id(),
  tokenHash: text('token_hash').notNull(),
  /** 'user' (tenant user) | 'platform' */
  actorType: text('actor_type').notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  platformUserId: uuid('platform_user_id').references(() => platformUsers.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  activeBranchId: uuid('active_branch_id'),
  csrfToken: text('csrf_token').notNull(),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: createdAt(),
  lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
  idleExpiresAt: ts('idle_expires_at').notNull(),
  expiresAt: ts('expires_at').notNull(),
  revokedAt: ts('revoked_at'),
}, (t) => [
  uniqueIndex('sessions_token_uq').on(t.tokenHash),
  index('sessions_user_idx').on(t.userId),
  index('sessions_tenant_idx').on(t.tenantId),
]);

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: id(),
  actorType: text('actor_type').notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  platformUserId: uuid('platform_user_id').references(() => platformUsers.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('password_reset_tokens_hash_uq').on(t.tokenHash)]);

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id'),
  actorType: text('actor_type').notNull(),
  actorId: uuid('actor_id'),
  /** Snapshot of the actor's name at the time, so the log stays readable after renames. */
  actorName: text('actor_name'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  summary: text('summary').notNull(),
  changes: jsonb('changes'),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: createdAt(),
}, (t) => [
  index('audit_logs_tenant_time_idx').on(t.tenantId, t.createdAt),
  index('audit_logs_entity_idx').on(t.entityType, t.entityId),
]);

export const loginHistory = pgTable('login_history', {
  id: id(),
  tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  actorType: text('actor_type').notNull(),
  userId: uuid('user_id'),
  platformUserId: uuid('platform_user_id'),
  identifier: text('identifier').notNull(),
  success: boolean('success').notNull(),
  reason: text('reason'),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: createdAt(),
}, (t) => [
  index('login_history_tenant_time_idx').on(t.tenantId, t.createdAt),
  index('login_history_user_time_idx').on(t.userId, t.createdAt),
]);

/**
 * Notifications. Audience:
 *  - tenant_id NULL + audience 'tenants' : broadcast to every tenant user (platform announcement)
 *  - tenant_id set + user_id NULL        : every user of that tenant
 *  - tenant_id set + user_id set         : one user
 *  - audience 'platform'                 : platform staff
 */
export const notifications = pgTable('notifications', {
  id: id(),
  tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  userId: uuid('user_id'),
  audience: text('audience').notNull().default('tenants'),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  link: text('link'),
  createdBy: text('created_by'),
  createdAt: createdAt(),
}, (t) => [index('notifications_target_idx').on(t.tenantId, t.userId, t.createdAt)]);

export const notificationReads = pgTable('notification_reads', {
  notificationId: uuid('notification_id').notNull().references(() => notifications.id, { onDelete: 'cascade' }),
  readerId: uuid('reader_id').notNull(),
  tenantId: uuid('tenant_id'),
  readAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.notificationId, t.readerId] })]);
