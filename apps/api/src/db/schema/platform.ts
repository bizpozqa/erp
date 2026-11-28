/** Platform-level tables: owned by the SaaS operator, not by any tenant. */
import { sql } from 'drizzle-orm';
import {
  boolean, index, integer, jsonb, numeric, pgTable, primaryKey, text, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, ts, updatedAt } from './common';

export const platformUsers = pgTable('platform_users', {
  id: id(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull(),
  /** 'super_admin' | 'support' — see @biz/shared PLATFORM_ROLES */
  role: text('role').notNull().default('support'),
  status: text('status').notNull().default('active'),
  lastLoginAt: ts('last_login_at'),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: ts('locked_until'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('platform_users_email_uq').on(t.email)]);

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: updatedAt(),
});

/** Module registry, synced from @biz/shared MODULES at startup. */
export const modules = pgTable('modules', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  icon: text('icon').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull(),
  status: text('status').notNull(),
  version: text('version').notNull(),
  tenantAvailable: boolean('tenant_available').notNull().default(true),
  branchScoped: boolean('branch_scoped').notNull().default(false),
  isPlaceholder: boolean('is_placeholder').notNull().default(false),
  navigation: jsonb('navigation').notNull().default(sql`'[]'::jsonb`),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: updatedAt(),
});

/** Permission catalog, synced from module manifests at startup. */
export const permissions = pgTable('permissions', {
  key: text('key').primaryKey(),
  moduleKey: text('module_key').notNull().references(() => modules.key, { onDelete: 'cascade' }),
  resource: text('resource').notNull(),
  action: text('action').notNull(),
  label: text('label').notNull(),
  groupName: text('group_name').notNull(),
  isSpecial: boolean('is_special').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
}, (t) => [index('permissions_module_idx').on(t.moduleKey)]);

export const subscriptionPlans = pgTable('subscription_plans', {
  id: id(),
  name: text('name').notNull(),
  code: text('code').notNull(),
  description: text('description'),
  monthlyPrice: numeric('monthly_price', { precision: 12, scale: 2 }).notNull().default('0'),
  annualPrice: numeric('annual_price', { precision: 12, scale: 2 }).notNull().default('0'),
  maxBranches: integer('max_branches').notNull().default(1),
  maxUsers: integer('max_users').notNull().default(5),
  trialDays: integer('trial_days').notNull().default(14),
  durationMonths: integer('duration_months').notNull().default(1),
  status: text('status').notNull().default('active'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('subscription_plans_code_uq').on(t.code)]);

/** Which modules each plan includes ("Enabled Modules"). */
export const planModules = pgTable('plan_modules', {
  planId: uuid('plan_id').notNull().references(() => subscriptionPlans.id, { onDelete: 'cascade' }),
  moduleKey: text('module_key').notNull().references(() => modules.key, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.planId, t.moduleKey] })]);

export const systemLogs = pgTable('system_logs', {
  id: id(),
  level: text('level').notNull(),
  source: text('source').notNull(),
  message: text('message').notNull(),
  context: jsonb('context'),
  tenantId: uuid('tenant_id'),
  createdAt: createdAt(),
}, (t) => [index('system_logs_level_time_idx').on(t.level, t.createdAt)]);
