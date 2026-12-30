/**
 * POS Billing tables. A sale belongs to a company and a branch. Item names, prices, staff
 * and payment type are copied onto the sale so receipts never change when masters change.
 */
import { sql } from 'drizzle-orm';
import { boolean, date, foreignKey, index, integer, jsonb, numeric, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { LoyaltyReward } from '@biz/shared';
import { createdAt, id } from './common';
import { branches, catalogItems, paymentTypes, tenants, users } from './tenant';

/**
 * A cashier's working day at one branch: Day Open to Close. Every sale belongs to the open
 * shift of its cashier, and the shift's business date is the day those sales count for.
 */
export const posShifts = pgTable('pos_shifts', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull(),
  userId: uuid('user_id').notNull(),
  userName: text('user_name').notNull(),
  /** The day these sales count for, in the branch's time zone, taken at Day Open. */
  businessDate: date('business_date').notNull(),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  /** The close report, kept as it was shown when the day was closed. */
  report: jsonb('report'),
}, (t) => [
  unique('pos_shifts_tenant_id_uq').on(t.tenantId, t.id),
  uniqueIndex('pos_shifts_one_open_uq').on(t.tenantId, t.branchId, t.userId).where(sql`${t.closedAt} is null`),
  index('pos_shifts_branch_date_idx').on(t.tenantId, t.branchId, t.businessDate),
  foreignKey({ columns: [t.tenantId, t.branchId], foreignColumns: [branches.tenantId, branches.id], name: 'pos_shifts_branch_fk' }),
  foreignKey({ columns: [t.tenantId, t.userId], foreignColumns: [users.tenantId, users.id], name: 'pos_shifts_user_fk' }),
]);

/**
 * Customers picked or added at the till. One mobile number per company, so the cashier can
 * find a returning customer by typing part of the number or the name.
 */
export const customers = pgTable('customers', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** Digits only (a leading + is kept), so "5555 1234" and "55551234" are the same number. */
  mobile: text('mobile').notNull(),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
}, (t) => [
  unique('customers_tenant_id_uq').on(t.tenantId, t.id),
  unique('customers_tenant_mobile_uq').on(t.tenantId, t.mobile),
  index('customers_tenant_name_idx').on(t.tenantId, t.name),
]);

export const posSales = pgTable('pos_sales', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull(),
  /** Running number per company; shown as INV-000001. */
  number: integer('number').notNull(),
  cashierUserId: uuid('cashier_user_id').notNull(),
  cashierName: text('cashier_name').notNull(),
  subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull(),
  /** 'percent' | 'amount' | null */
  discountType: text('discount_type'),
  discountValue: numeric('discount_value', { precision: 14, scale: 2 }),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  total: numeric('total', { precision: 14, scale: 2 }).notNull(),
  /** Null when nothing was due, e.g. a 100% loyalty reward. */
  paymentTypeId: uuid('payment_type_id'),
  paymentTypeName: text('payment_type_name').notNull(),
  paymentReference: text('payment_reference'),
  /** Tip on top of the bill, optionally for one staff member (null = shared). */
  tipAmount: numeric('tip_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  tipStaffUserId: uuid('tip_staff_user_id'),
  tipStaffName: text('tip_staff_name'),
  amountReceived: numeric('amount_received', { precision: 14, scale: 2 }),
  changeDue: numeric('change_due', { precision: 14, scale: 2 }),
  /** 'completed' | 'canceled'. Every report, shift and cash book counts completed sales only. */
  status: text('status').notNull().default('completed'),
  canceledAt: timestamp('canceled_at', { withTimezone: true }),
  canceledBy: uuid('canceled_by'),
  canceledByName: text('canceled_by_name'),
  cancelReason: text('cancel_reason'),
  /** The cashier's shift and the business day the sale counts for (null for sales made before shifts). */
  shiftId: uuid('shift_id'),
  businessDate: date('business_date'),
  /** The customer, if one was picked; name and mobile are copied so the receipt never changes. */
  customerId: uuid('customer_id'),
  customerName: text('customer_name'),
  customerMobile: text('customer_mobile'),
  notes: text('notes'),
  createdAt: createdAt(),
}, (t) => [
  unique('pos_sales_tenant_id_uq').on(t.tenantId, t.id),
  unique('pos_sales_tenant_number_uq').on(t.tenantId, t.number),
  index('pos_sales_branch_created_idx').on(t.tenantId, t.branchId, t.createdAt),
  foreignKey({ columns: [t.tenantId, t.branchId], foreignColumns: [branches.tenantId, branches.id], name: 'pos_sales_branch_fk' }),
  foreignKey({ columns: [t.tenantId, t.cashierUserId], foreignColumns: [users.tenantId, users.id], name: 'pos_sales_cashier_fk' }),
  foreignKey({ columns: [t.tenantId, t.paymentTypeId], foreignColumns: [paymentTypes.tenantId, paymentTypes.id], name: 'pos_sales_payment_type_fk' }),
  foreignKey({ columns: [t.tenantId, t.tipStaffUserId], foreignColumns: [users.tenantId, users.id], name: 'pos_sales_tip_staff_fk' }),
  foreignKey({ columns: [t.tenantId, t.shiftId], foreignColumns: [posShifts.tenantId, posShifts.id], name: 'pos_sales_shift_fk' }),
  index('pos_sales_shift_idx').on(t.shiftId),
  index('pos_sales_canceled_idx').on(t.tenantId, t.canceledAt).where(sql`${t.canceledAt} is not null`),
  foreignKey({ columns: [t.tenantId, t.customerId], foreignColumns: [customers.tenantId, customers.id], name: 'pos_sales_customer_fk' }),
  index('pos_sales_customer_idx').on(t.tenantId, t.customerId),
]);

export const posSaleItems = pgTable('pos_sale_items', {
  id: id(),
  tenantId: uuid('tenant_id').notNull(),
  saleId: uuid('sale_id').notNull(),
  itemId: uuid('item_id').notNull(),
  kind: text('kind').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  unitPrice: numeric('unit_price', { precision: 14, scale: 2 }).notNull(),
  quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull(),
  staffUserId: uuid('staff_user_id'),
  staffName: text('staff_name'),
  /** This line's share of the bill discount, and the line value after it. */
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  netAmount: numeric('net_amount', { precision: 14, scale: 2 }),
  /** Staff commission, copied from the service at the time of sale. */
  commissionType: text('commission_type'),
  commissionRate: numeric('commission_rate', { precision: 14, scale: 2 }),
  commissionAmount: numeric('commission_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  position: integer('position').notNull().default(0),
}, (t) => [
  index('pos_sale_items_sale_idx').on(t.saleId),
  index('pos_sale_items_staff_idx').on(t.tenantId, t.staffUserId),
  foreignKey({ columns: [t.tenantId, t.saleId], foreignColumns: [posSales.tenantId, posSales.id], name: 'pos_sale_items_sale_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.itemId], foreignColumns: [catalogItems.tenantId, catalogItems.id], name: 'pos_sale_items_item_fk' }),
  foreignKey({ columns: [t.tenantId, t.staffUserId], foreignColumns: [users.tenantId, users.id], name: 'pos_sale_items_staff_fk' }),
]);

/** Each payment of a sale; a bill can be split, e.g. 60 cash + 40 card. */
export const posSalePayments = pgTable('pos_sale_payments', {
  id: id(),
  tenantId: uuid('tenant_id').notNull(),
  saleId: uuid('sale_id').notNull(),
  paymentTypeId: uuid('payment_type_id').notNull(),
  paymentTypeName: text('payment_type_name').notNull(),
  method: text('method').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  reference: text('reference'),
  position: integer('position').notNull().default(0),
}, (t) => [
  index('pos_sale_payments_sale_idx').on(t.saleId),
  index('pos_sale_payments_type_idx').on(t.tenantId, t.paymentTypeId),
  foreignKey({ columns: [t.tenantId, t.saleId], foreignColumns: [posSales.tenantId, posSales.id], name: 'pos_sale_payments_sale_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.paymentTypeId], foreignColumns: [paymentTypes.tenantId, paymentTypes.id], name: 'pos_sale_payments_type_fk' }),
]);

/**
 * Cash Book: the cash drawer of one branch, one business day at a time. The opening is typed
 * in by hand; cash sales come from POS; entries add cash in or take it out (paid to someone).
 */
export const cashBookDays = pgTable('cash_book_days', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull(),
  businessDate: date('business_date').notNull(),
  openingAmount: numeric('opening_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  updatedBy: uuid('updated_by'),
  updatedByName: text('updated_by_name'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique('cash_book_days_day_uq').on(t.tenantId, t.branchId, t.businessDate),
  foreignKey({ columns: [t.tenantId, t.branchId], foreignColumns: [branches.tenantId, branches.id], name: 'cash_book_days_branch_fk' }),
]);

export const cashBookEntries = pgTable('cash_book_entries', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull(),
  businessDate: date('business_date').notNull(),
  /** 'add' (cash in) | 'reduce' (cash out) */
  type: text('type').notNull(),
  paidTo: text('paid_to').notNull(),
  reason: text('reason').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  /** For 'reduce': a business expense that comes off the net profit (false = bank deposit, owner's cash…). */
  isExpense: boolean('is_expense').notNull().default(true),
  createdBy: uuid('created_by'),
  createdByName: text('created_by_name'),
  createdAt: createdAt(),
}, (t) => [
  index('cash_book_entries_day_idx').on(t.tenantId, t.branchId, t.businessDate),
  foreignKey({ columns: [t.tenantId, t.branchId], foreignColumns: [branches.tenantId, branches.id], name: 'cash_book_entries_branch_fk' }),
]);

/** Loyalty Stamps: the rewards of one company. No row = the default rewards. */
export const loyaltySettings = pgTable('loyalty_settings', {
  tenantId: uuid('tenant_id').primaryKey().references(() => tenants.id, { onDelete: 'cascade' }),
  rewards: jsonb('rewards').$type<LoyaltyReward[]>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** A customer's current stamp card. Customers without a row have no stamps yet. */
export const loyaltyCards = pgTable('loyalty_cards', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id').notNull(),
  stamps: integer('stamps').notNull().default(0),
  /** Rewards already used on this card, by the stamps they need. Emptied when a new card starts. */
  used: jsonb('used').$type<number[]>().notNull().default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique('loyalty_cards_customer_uq').on(t.tenantId, t.customerId),
  foreignKey({ columns: [t.tenantId, t.customerId], foreignColumns: [customers.tenantId, customers.id], name: 'loyalty_cards_customer_fk' }).onDelete('cascade'),
]);

/** Every change to a stamp card: earned on a bill, reward used on a bill, or corrected by hand. */
export const loyaltyEntries = pgTable('loyalty_entries', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id').notNull(),
  saleId: uuid('sale_id'),
  /** 'earn' | 'reward' | 'adjust' */
  type: text('type').notNull(),
  change: integer('change').notNull(),
  stampsAfter: integer('stamps_after').notNull(),
  rewardStamps: integer('reward_stamps'),
  rewardPercent: numeric('reward_percent', { precision: 5, scale: 2 }),
  reason: text('reason'),
  createdBy: uuid('created_by'),
  createdByName: text('created_by_name'),
  createdAt: createdAt(),
}, (t) => [
  index('loyalty_entries_customer_idx').on(t.tenantId, t.customerId, t.createdAt),
  uniqueIndex('loyalty_entries_sale_uq').on(t.tenantId, t.saleId),
  foreignKey({ columns: [t.tenantId, t.customerId], foreignColumns: [customers.tenantId, customers.id], name: 'loyalty_entries_customer_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.saleId], foreignColumns: [posSales.tenantId, posSales.id], name: 'loyalty_entries_sale_fk' }).onDelete('cascade'),
]);
