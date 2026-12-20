/**
 * Tenant-owned tables. EVERY table here carries tenant_id and is protected by a
 * PostgreSQL Row-Level Security policy (see migrations/0001_security.sql).
 *
 * Child tables reference parents through composite (tenant_id, id) foreign keys, so the
 * database itself refuses to link, e.g., a user of tenant A to a branch of tenant B.
 */
import { sql } from 'drizzle-orm';
import {
  boolean, date, foreignKey, index, integer, jsonb, numeric, pgTable, primaryKey, text, unique, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, deletedAt, id, ts, updatedAt } from './common';
import { modules, permissions, subscriptionPlans } from './platform';

export const tenants = pgTable('tenants', {
  id: id(),
  name: text('name').notNull(),
  code: text('code').notNull(),
  logoUrl: text('logo_url'),
  contactPerson: text('contact_person'),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  country: text('country'),
  currency: text('currency').notNull().default('USD'),
  timezone: text('timezone').notNull().default('UTC'),
  /** 'active' | 'inactive' | 'suspended' */
  status: text('status').notNull().default('active'),
  statusReason: text('status_reason'),
  registeredAt: date('registered_at').notNull().defaultNow(),
  notes: text('notes'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [
  uniqueIndex('tenants_code_uq').on(sql`lower(${t.code})`).where(sql`${t.deletedAt} is null`),
  index('tenants_status_idx').on(t.status),
]);

export const tenantSettings = pgTable('tenant_settings', {
  tenantId: uuid('tenant_id').primaryKey().references(() => tenants.id, { onDelete: 'cascade' }),
  dateFormat: text('date_format').notNull().default('DD/MM/YYYY'),
  timeFormat: text('time_format').notNull().default('24h'),
  weekStart: text('week_start').notNull().default('monday'),
  defaultPageSize: integer('default_page_size').notNull().default(20),
  /** Who a POS tip goes to by default: 'shared' (all staff) or 'logged' (the signed-in staff member). */
  tipDefault: text('tip_default').notNull().default('shared'),
  language: text('language').notNull().default('en'),
  numberFormat: text('number_format').notNull().default('1,234.56'),
  passwordMinLength: integer('password_min_length').notNull().default(8),
  passwordRequireMixed: boolean('password_require_mixed').notNull().default(false),
  sessionTimeoutMinutes: integer('session_timeout_minutes').notNull().default(480),
  maxLoginAttempts: integer('max_login_attempts').notNull().default(5),
  lockoutMinutes: integer('lockout_minutes').notNull().default(15),
  preferences: jsonb('preferences').notNull().default(sql`'{}'::jsonb`),
  updatedAt: updatedAt(),
});

export const subscriptions = pgTable('subscriptions', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  planId: uuid('plan_id').notNull().references(() => subscriptionPlans.id),
  /** 'trial' | 'active' | 'expired' | 'suspended' | 'cancelled' */
  status: text('status').notNull(),
  billingCycle: text('billing_cycle').notNull().default('monthly'),
  isCurrent: boolean('is_current').notNull().default(true),
  trialEndsAt: ts('trial_ends_at'),
  currentPeriodStart: ts('current_period_start').notNull().defaultNow(),
  currentPeriodEnd: ts('current_period_end').notNull(),
  cancelledAt: ts('cancelled_at'),
  /** Reserved for a future payment gateway (external customer/subscription IDs). */
  externalRef: text('external_ref'),
  notes: text('notes'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('subscriptions_current_uq').on(t.tenantId).where(sql`${t.isCurrent}`),
  index('subscriptions_tenant_status_idx').on(t.tenantId, t.status),
  index('subscriptions_period_end_idx').on(t.currentPeriodEnd),
]);

export const tenantModules = pgTable('tenant_modules', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  moduleKey: text('module_key').notNull().references(() => modules.key, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  settings: jsonb('settings').notNull().default(sql`'{}'::jsonb`),
  /** When true the module is limited to the branches listed in branch_modules. */
  restrictToBranches: boolean('restrict_to_branches').notNull().default(false),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.tenantId, t.moduleKey] })]);

export const users = pgTable('users', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  fullName: text('full_name').notNull(),
  username: text('username').notNull(),
  email: text('email').notNull(),
  phone: text('phone'),
  avatarUrl: text('avatar_url'),
  passwordHash: text('password_hash').notNull(),
  /** 'active' | 'inactive' (locked is tracked with locked_until) */
  status: text('status').notNull().default('active'),
  /** Company Owner: always has every permission of the tenant's enabled modules. */
  isOwner: boolean('is_owner').notNull().default(false),
  /** Company-wide branch access. When false, access comes from user_branch_access. */
  allBranches: boolean('all_branches').notNull().default(false),
  /** Position in the staff list (Masters → Users) and the POS staff picker; dragged into order by an admin. */
  sortOrder: integer('sort_order').notNull().default(0),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: ts('locked_until'),
  lastLoginAt: ts('last_login_at'),
  passwordChangedAt: ts('password_changed_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [
  unique('users_tenant_id_uq').on(t.tenantId, t.id),
  uniqueIndex('users_tenant_username_uq').on(t.tenantId, t.username).where(sql`${t.deletedAt} is null`),
  uniqueIndex('users_tenant_email_uq').on(t.tenantId, t.email).where(sql`${t.deletedAt} is null`),
  index('users_tenant_status_idx').on(t.tenantId, t.status),
]);

export const branches = pgTable('branches', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  code: text('code').notNull(),
  address: text('address'),
  phone: text('phone'),
  email: text('email'),
  managerUserId: uuid('manager_user_id'),
  status: text('status').notNull().default('active'),
  openingDate: date('opening_date'),
  timezone: text('timezone'),
  notes: text('notes'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [
  unique('branches_tenant_id_uq').on(t.tenantId, t.id),
  uniqueIndex('branches_tenant_code_uq').on(t.tenantId, sql`lower(${t.code})`).where(sql`${t.deletedAt} is null`),
  index('branches_tenant_status_idx').on(t.tenantId, t.status),
  foreignKey({ columns: [t.tenantId, t.managerUserId], foreignColumns: [users.tenantId, users.id], name: 'branches_manager_fk' }),
]);

export const branchModules = pgTable('branch_modules', {
  tenantId: uuid('tenant_id').notNull(),
  branchId: uuid('branch_id').notNull(),
  moduleKey: text('module_key').notNull().references(() => modules.key, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
}, (t) => [
  primaryKey({ columns: [t.branchId, t.moduleKey] }),
  foreignKey({ columns: [t.tenantId, t.branchId], foreignColumns: [branches.tenantId, branches.id], name: 'branch_modules_branch_fk' }).onDelete('cascade'),
]);

export const userBranchAccess = pgTable('user_branch_access', {
  tenantId: uuid('tenant_id').notNull(),
  userId: uuid('user_id').notNull(),
  branchId: uuid('branch_id').notNull(),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.branchId] }),
  index('uba_branch_idx').on(t.branchId),
  foreignKey({ columns: [t.tenantId, t.userId], foreignColumns: [users.tenantId, users.id], name: 'uba_user_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.branchId], foreignColumns: [branches.tenantId, branches.id], name: 'uba_branch_fk' }).onDelete('cascade'),
]);

export const roles = pgTable('roles', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  /** Seeded from a template; still fully editable by the company. */
  isTemplate: boolean('is_template').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [
  unique('roles_tenant_id_uq').on(t.tenantId, t.id),
  uniqueIndex('roles_tenant_name_uq').on(t.tenantId, sql`lower(${t.name})`).where(sql`${t.deletedAt} is null`),
]);

export const rolePermissions = pgTable('role_permissions', {
  tenantId: uuid('tenant_id').notNull(),
  roleId: uuid('role_id').notNull(),
  permissionKey: text('permission_key').notNull().references(() => permissions.key, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.roleId, t.permissionKey] }),
  foreignKey({ columns: [t.tenantId, t.roleId], foreignColumns: [roles.tenantId, roles.id], name: 'role_permissions_role_fk' }).onDelete('cascade'),
]);

export const userRoles = pgTable('user_roles', {
  tenantId: uuid('tenant_id').notNull(),
  userId: uuid('user_id').notNull(),
  roleId: uuid('role_id').notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.roleId] }),
  index('user_roles_role_idx').on(t.roleId),
  foreignKey({ columns: [t.tenantId, t.userId], foreignColumns: [users.tenantId, users.id], name: 'user_roles_user_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.roleId], foreignColumns: [roles.tenantId, roles.id], name: 'user_roles_role_fk' }).onDelete('cascade'),
]);

export const supportRequests = pgTable('support_requests', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  userId: uuid('user_id'),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  /** 'open' | 'in_progress' | 'resolved' */
  status: text('status').notNull().default('open'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('support_requests_tenant_idx').on(t.tenantId, t.createdAt)]);

/** Master data categories, picked from a list when creating products, services and packages. */
export const categories = pgTable('categories', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** 'all' | 'product' | 'service' | 'package': which lists offer this category. */
  appliesTo: text('applies_to').notNull().default('all'),
  description: text('description'),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [
  unique('categories_tenant_id_uq').on(t.tenantId, t.id),
  uniqueIndex('categories_tenant_name_uq').on(t.tenantId, sql`lower(${t.name})`).where(sql`${t.deletedAt} is null`),
]);

/**
 * Master data: products, services and packages share one table, told apart by `kind`
 * ('product' | 'service' | 'package'). Codes are unique per company and kind.
 */
export const catalogItems = pgTable('catalog_items', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  categoryId: uuid('category_id'),
  description: text('description'),
  /** Products: unit of measure, e.g. pcs, kg. */
  unit: text('unit'),
  price: numeric('price', { precision: 14, scale: 2 }).notNull().default('0'),
  cost: numeric('cost', { precision: 14, scale: 2 }),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  barcode: text('barcode'),
  /** Services: how long the service takes. */
  durationMinutes: integer('duration_minutes'),
  /** Packages: how many days the package is valid for. */
  validityDays: integer('validity_days'),
  /** Services: staff commission per sale, 'percent' of the net line value or a fixed 'amount' per unit. */
  commissionType: text('commission_type'),
  commissionValue: numeric('commission_value', { precision: 14, scale: 2 }),
  /** Services: the cashier may change the unit price on the bill. */
  openPrice: boolean('open_price').notNull().default(false),
  /** Services: favorites come first on POS Billing and in the services list. */
  favorite: boolean('favorite').notNull().default(false),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [
  unique('catalog_items_tenant_id_uq').on(t.tenantId, t.id),
  uniqueIndex('catalog_items_tenant_kind_code_uq').on(t.tenantId, t.kind, sql`lower(${t.code})`).where(sql`${t.deletedAt} is null`),
  index('catalog_items_tenant_kind_idx').on(t.tenantId, t.kind, t.status),
  index('catalog_items_category_idx').on(t.categoryId),
  foreignKey({ columns: [t.tenantId, t.categoryId], foreignColumns: [categories.tenantId, categories.id], name: 'catalog_items_category_fk' }),
]);

/** What a package contains: products and services with quantities. */
export const packageItems = pgTable('package_items', {
  tenantId: uuid('tenant_id').notNull(),
  packageId: uuid('package_id').notNull(),
  itemId: uuid('item_id').notNull(),
  quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull().default('1'),
  position: integer('position').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.packageId, t.itemId] }),
  index('package_items_item_idx').on(t.itemId),
  foreignKey({ columns: [t.tenantId, t.packageId], foreignColumns: [catalogItems.tenantId, catalogItems.id], name: 'package_items_package_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.itemId], foreignColumns: [catalogItems.tenantId, catalogItems.id], name: 'package_items_item_fk' }).onDelete('cascade'),
]);

/** How customers pay: cash, card, Fawran, … Picked from this list when taking payments. */
export const paymentTypes = pgTable('payment_types', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  code: text('code').notNull(),
  /** 'cash' | 'card' | 'bank_transfer' | 'wallet' | 'cheque' | 'other' */
  method: text('method').notNull().default('other'),
  /** Ask for a reference (card slip, transfer number) when this type is used. */
  requiresReference: boolean('requires_reference').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  description: text('description'),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [
  unique('payment_types_tenant_id_uq').on(t.tenantId, t.id),
  uniqueIndex('payment_types_tenant_code_uq').on(t.tenantId, sql`lower(${t.code})`).where(sql`${t.deletedAt} is null`),
  uniqueIndex('payment_types_tenant_name_uq').on(t.tenantId, sql`lower(${t.name})`).where(sql`${t.deletedAt} is null`),
]);

/**
 * Stock on hand per product per branch. Kept simple until the Inventory module arrives:
 * set in Masters > Products, reduced by POS sales. No row = stock not tracked.
 */
export const itemStock = pgTable('item_stock', {
  tenantId: uuid('tenant_id').notNull(),
  branchId: uuid('branch_id').notNull(),
  itemId: uuid('item_id').notNull(),
  quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull().default('0'),
  updatedAt: updatedAt(),
}, (t) => [
  primaryKey({ columns: [t.branchId, t.itemId] }),
  index('item_stock_item_idx').on(t.tenantId, t.itemId),
  foreignKey({ columns: [t.tenantId, t.branchId], foreignColumns: [branches.tenantId, branches.id], name: 'item_stock_branch_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.itemId], foreignColumns: [catalogItems.tenantId, catalogItems.id], name: 'item_stock_item_fk' }).onDelete('cascade'),
]);
