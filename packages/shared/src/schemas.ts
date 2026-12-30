/**
 * Request validation schemas, shared by API (authoritative) and web forms (convenience).
 * Note: none of these accept tenant_id. The tenant always comes from the server session.
 */
import { z } from 'zod';
import { BILLING_CYCLES, BRANCH_STATUSES, PLAN_STATUSES, SUBSCRIPTION_STATUSES, TENANT_STATUSES } from './constants';

const optionalText = (max = 255) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v === '' ? null : v));
const code = z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_-]+$/, 'Letters, numbers, - and _ only');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  status: z.string().trim().max(32).optional(),
});

export const passwordSchema = z
  .string()
  .min(8, 'At least 8 characters')
  .max(128);

export const loginSchema = z.object({
  companyCode: code,
  identifier: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(128),
});
export const platformLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(128),
});
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});
export const forgotPasswordSchema = z.object({
  companyCode: code.optional(),
  email: z.string().trim().toLowerCase().email(),
});
export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: passwordSchema,
});

export const companyProfileSchema = z.object({
  name: z.string().trim().min(2).max(150),
  contactPerson: optionalText(150),
  phone: optionalText(40),
  email: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal('').transform(() => null)),
  address: optionalText(500),
  country: optionalText(80),
  currency: z.string().trim().length(3).toUpperCase(),
  timezone: z.string().trim().min(1).max(64),
  notes: optionalText(2000),
});

export const createTenantSchema = companyProfileSchema.extend({
  code,
  planId: z.string().uuid(),
  subscriptionStatus: z.enum(['trial', 'active']).default('trial'),
  billingCycle: z.enum(BILLING_CYCLES).default('monthly'),
  owner: z.object({
    fullName: z.string().trim().min(2).max(150),
    username: z.string().trim().toLowerCase().min(3).max(50).regex(/^[a-z0-9._-]+$/),
    email: z.string().trim().toLowerCase().email(),
    password: passwordSchema,
  }),
});

export const tenantStatusSchema = z.object({
  status: z.enum(TENANT_STATUSES),
  reason: optionalText(500),
});

export const branchSchema = z.object({
  name: z.string().trim().min(2).max(150),
  code,
  address: optionalText(500),
  phone: optionalText(40),
  email: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal('').transform(() => null)),
  managerUserId: z.string().uuid().optional().nullable().or(z.literal('').transform(() => null)),
  status: z.enum(BRANCH_STATUSES).default('active'),
  openingDate: dateStr.optional().nullable().or(z.literal('').transform(() => null)),
  timezone: optionalText(64),
  notes: optionalText(2000),
});

export const userCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  username: z.string().trim().toLowerCase().min(3).max(50).regex(/^[a-z0-9._-]+$/, 'Lowercase letters, numbers, . _ -'),
  email: z.string().trim().toLowerCase().email(),
  phone: optionalText(40),
  password: passwordSchema,
  roleIds: z.array(z.string().uuid()).default([]),
  allBranches: z.boolean().default(false),
  branchIds: z.array(z.string().uuid()).default([]),
  status: z.enum(['active', 'inactive']).default('active'),
});
// Explicit (no defaults): an omitted field must mean "leave unchanged", never "reset".
export const userUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  username: z.string().trim().toLowerCase().min(3).max(50).regex(/^[a-z0-9._-]+$/, 'Lowercase letters, numbers, . _ -').optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  phone: optionalText(40),
  roleIds: z.array(z.string().uuid()).optional(),
  allBranches: z.boolean().optional(),
  branchIds: z.array(z.string().uuid()).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});
export const userStatusSchema = z.object({ status: z.enum(['active', 'inactive']) });
export const adminResetPasswordSchema = z.object({ newPassword: passwordSchema });

export const roleSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: optionalText(500),
  permissions: z.array(z.string().max(120)).default([]),
});

export const planSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code,
  description: optionalText(1000),
  monthlyPrice: z.coerce.number().min(0).max(1_000_000),
  annualPrice: z.coerce.number().min(0).max(10_000_000),
  maxBranches: z.coerce.number().int().min(1).max(10_000),
  maxUsers: z.coerce.number().int().min(1).max(100_000),
  trialDays: z.coerce.number().int().min(0).max(365),
  durationMonths: z.coerce.number().int().min(1).max(120),
  status: z.enum(PLAN_STATUSES).default('active'),
  moduleKeys: z.array(z.string().max(64)).default([]),
});

export const subscriptionUpdateSchema = z.object({
  planId: z.string().uuid(),
  status: z.enum(SUBSCRIPTION_STATUSES),
  billingCycle: z.enum(BILLING_CYCLES),
  currentPeriodEnd: dateStr,
  notes: optionalText(1000),
});

export const generalSettingsSchema = z.object({
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']),
  timeFormat: z.enum(['12h', '24h']),
  weekStart: z.enum(['sunday', 'monday', 'saturday']),
  defaultPageSize: z.coerce.number().int().min(10).max(100),
  tipDefault: z.enum(['shared', 'logged']).default('shared'),
});
export const localizationSettingsSchema = z.object({
  language: z.string().min(2).max(10),
  currency: z.string().trim().length(3).toUpperCase(),
  timezone: z.string().min(1).max(64),
  numberFormat: z.enum(['1,234.56', '1.234,56', '1 234,56', '1,23,456.78']),
  country: optionalText(80),
});
export const securitySettingsSchema = z.object({
  passwordMinLength: z.coerce.number().int().min(8).max(64),
  passwordRequireMixed: z.boolean(),
  sessionTimeoutMinutes: z.coerce.number().int().min(5).max(1440),
  maxLoginAttempts: z.coerce.number().int().min(3).max(20),
  lockoutMinutes: z.coerce.number().int().min(1).max(1440),
});

export const moduleConfigSchema = z.object({
  enabled: z.boolean(),
  branchIds: z.array(z.string().uuid()).optional(),
});

export const notificationSchema = z.object({
  title: z.string().trim().min(2).max(150),
  body: z.string().trim().max(2000).default(''),
  tenantId: z.string().uuid().optional().nullable(),
});

export const platformSettingsSchema = z.object({
  platformName: z.string().trim().min(2).max(100),
  supportEmail: z.string().trim().email(),
  supportPhone: optionalText(40),
  defaultTrialDays: z.coerce.number().int().min(0).max(365),
  allowSelfSignup: z.boolean(),
  maintenanceMessage: optionalText(500),
});

// ---- Master data: products, services, packages ---------------------------------------------

export const CATALOG_KINDS = ['product', 'service', 'package'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];
export const CATEGORY_APPLIES_TO = ['all', ...CATALOG_KINDS] as const;

export const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  /** Which lists offer the category: all, or only products / services / packages. */
  appliesTo: z.enum(CATEGORY_APPLIES_TO).default('all'),
  description: optionalText(1000),
  status: z.enum(['active', 'inactive']).default('active'),
});

const money = z.coerce.number({ error: 'Must be a number' }).min(0, 'Cannot be negative').max(100_000_000).transform((v) => Math.round(v * 100) / 100);
const blankToNull = (v: unknown) => (v === '' || v === undefined ? null : v);
const optionalMoney = z.preprocess(blankToNull, money.nullable()).optional().transform((v) => v ?? null);
const optionalInt = (max: number) =>
  z.preprocess(blankToNull, z.coerce.number({ error: 'Must be a number' }).int('Whole number').min(0).max(max).nullable()).optional().transform((v) => v ?? null);

export const packageComponentSchema = z.object({
  /** Code of a product or service of this company. */
  code: z.string().trim().min(1).max(32),
  quantity: z.coerce.number().positive('Must be more than 0').max(100_000).default(1),
});

export const COMMISSION_TYPES = ['percent', 'amount'] as const;

/** One product, service or package. Fields that do not apply to a kind are ignored. */
export const catalogItemSchema = z.object({
  code,
  name: z.string().trim().min(2).max(200),
  /** A category of this company (see categorySchema); empty = none. */
  categoryId: z.preprocess(blankToNull, z.string().uuid('Choose a category from the list').nullable()).optional().transform((v) => v ?? null),
  description: optionalText(2000),
  unit: optionalText(30),
  price: money,
  cost: optionalMoney,
  taxRate: z.preprocess(blankToNull, z.coerce.number({ error: 'Must be a number' }).min(0).max(100).nullable()).optional().transform((v) => v ?? 0),
  barcode: optionalText(64),
  durationMinutes: optionalInt(100_000),
  validityDays: optionalInt(36_500),
  /** Services: staff commission. "Percent" of the net line value, or a fixed "Value" per service. */
  commissionType: z.preprocess((v) => {
    if (v === null || v === undefined) return null;
    const t = String(v).trim().toLowerCase();
    if (!t) return null;
    if (['%', 'percent', 'percentage', 'pct'].includes(t)) return 'percent';
    if (['value', 'amount', 'fixed', 'flat'].includes(t)) return 'amount';
    return t;
  }, z.enum(COMMISSION_TYPES, { error: 'Use Percent or Value' }).nullable()).optional().transform((v) => v ?? null),
  commissionValue: optionalMoney,
  /** Services: "Open price" — the cashier may change the unit price on the bill (POS Billing). */
  openPrice: z.preprocess((v) => {
    if (typeof v === 'string') {
      const t = v.trim().toLowerCase();
      if (['yes', 'y', 'true', '1', 'active', 'on'].includes(t)) return true;
      if (['no', 'n', 'false', '0', '', 'inactive', 'off'].includes(t)) return false;
    }
    if (v === undefined || v === null) return false;
    return v;
  }, z.boolean({ error: 'Use Yes or No' })).optional().transform((v) => v ?? false),
  /** Services: favorites come first (with their own card colour) on POS Billing and in the services list. */
  favorite: z.preprocess((v) => {
    if (typeof v === 'string') {
      const t = v.trim().toLowerCase();
      if (['yes', 'y', 'true', '1', 'active', 'on'].includes(t)) return true;
      if (['no', 'n', 'false', '0', '', 'inactive', 'off'].includes(t)) return false;
    }
    if (v === undefined || v === null) return false;
    return v;
  }, z.boolean({ error: 'Use Yes or No' })).optional().transform((v) => v ?? false),
  status: z.enum(['active', 'inactive']).default('active'),
  components: z.array(packageComponentSchema).max(200).default([]),
  /**
   * Products only: stock on hand in the user's current branch. Empty = leave as it is
   * (a product with no stock set is not tracked and shows no stock in POS).
   */
  stock: z
    .preprocess(blankToNull, z.coerce.number({ error: 'Must be a number' }).min(-1_000_000).max(1_000_000_000).nullable())
    .optional()
    .transform((v) => (v === undefined || v === null ? null : Math.round(v * 1000) / 1000)),
}).transform((v, ctx) => {
  // A commission amount with no type means a percentage; no amount means no commission.
  const commissionType = v.commissionValue ? (v.commissionType ?? 'percent') : null;
  if (commissionType === 'percent' && (v.commissionValue ?? 0) > 100) {
    ctx.addIssue({ code: 'custom', path: ['commissionValue'], message: 'A percentage cannot be more than 100' });
  }
  return { ...v, commissionType, commissionValue: commissionType ? v.commissionValue : null };
});
export type CatalogItemInput = z.input<typeof catalogItemSchema>;

/** Bulk delete: up to 500 records at a time. */
export const bulkIdsSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });

/** Bulk import: rows are validated one by one on the server, so they arrive untyped. */
export const bulkImportSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(1000),
  /** true: check every row and report, but save nothing. */
  dryRun: z.boolean().default(false),
});
export const USER_IMPORT_MAX_ROWS = 200;

/**
 * Parses "BP01:1; SV01:2" (or "BP01*1, SV01") into package components.
 * Separators: ; , or new line. Quantity defaults to 1.
 */
export function parseComponents(text: string): { code: string; quantity: number }[] {
  return text
    .split(/[;,\n]+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const m = p.match(/^(.+?)\s*(?:[:×*]\s*([\d.]+))?$/);
      return { code: (m?.[1] ?? p).trim(), quantity: m?.[2] ? Number(m[2]) : 1 };
    });
}
export function formatComponents(items: { code: string; quantity: number | string }[]): string {
  return items.map((c) => `${c.code}:${Number(c.quantity)}`).join('; ');
}

// ---- Payment types ---------------------------------------------------------------------------

export const PAYMENT_METHODS = ['cash', 'card', 'bank_transfer', 'wallet', 'cheque', 'other'] as const;
export const PAYMENT_METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = {
  cash: 'Cash', card: 'Card', bank_transfer: 'Bank transfer', wallet: 'Mobile wallet', cheque: 'Cheque', other: 'Other',
};
/** Default payment types every new company starts with. */
export const DEFAULT_PAYMENT_TYPES = [
  { name: 'Cash', code: 'CASH', method: 'cash', requiresReference: false, sortOrder: 1, description: null },
  { name: 'Card', code: 'CARD', method: 'card', requiresReference: false, sortOrder: 2, description: 'Debit or credit card' },
  { name: 'Fawran', code: 'FAWRAN', method: 'bank_transfer', requiresReference: true, sortOrder: 3, description: 'Instant bank transfer (QCB Fawran)' },
] as const;

const yesNo = z.preprocess((v) => {
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (['yes', 'y', 'true', '1'].includes(t)) return true;
    if (['no', 'n', 'false', '0', ''].includes(t)) return false;
  }
  if (v === undefined || v === null) return false;
  return v;
}, z.boolean({ error: 'Use Yes or No' }));

export const paymentTypeSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code,
  method: z.enum(PAYMENT_METHODS).default('other'),
  requiresReference: yesNo.optional().transform((v) => v ?? false),
  sortOrder: z.preprocess(blankToNull, z.coerce.number({ error: 'Must be a number' }).int().min(0).max(9999).nullable()).optional().transform((v) => v ?? 0),
  description: optionalText(500),
  status: z.enum(['active', 'inactive']).default('active'),
});

// ---- POS sales -------------------------------------------------------------------------------

/** Keeps the digits of a mobile number (and a leading +), so spaces and dashes never make a second customer. */
export const normalizeMobile = (v: string) => {
  const t = v.trim();
  return (t.startsWith('+') ? '+' : '') + t.replace(/\D/g, '');
};
export const posCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Enter the customer name').max(150),
  mobile: z.string().transform(normalizeMobile).pipe(z.string().regex(/^\+?\d{6,15}$/, 'Enter a valid mobile number')),
});
export type PosCustomerInput = z.input<typeof posCustomerSchema>;

export const posSaleSchema = z.object({
  /** The customer picked at the till (optional: walk-in sales have none). */
  customerId: z.string().uuid().optional().nullable(),
  items: z
    .array(z.object({
      itemId: z.string().uuid(),
      quantity: z.coerce.number().positive('Must be more than 0').max(100_000),
      /** Staff member for the line (required for services and packages). */
      staffUserId: z.string().uuid().optional().nullable(),
      /** Unit price typed by the cashier; used only for items with Open price on (otherwise the saved price wins). */
      unitPrice: z.coerce.number({ error: 'Must be a number' }).min(0, 'Cannot be negative').max(100_000_000).optional().nullable(),
    }))
    .min(1, 'The cart is empty.')
    .max(500),
  discount: z
    .object({ type: z.enum(['percent', 'amount']), value: z.coerce.number().min(0).max(100_000_000) })
    .optional()
    .nullable(),
  /** Loyalty Stamps: the reward to use on this bill, named by the stamps it needs. Replaces the discount. */
  loyaltyReward: z.coerce.number().int().min(1).max(100).optional().nullable(),
  /** Optional tip on top of the bill; staffUserId null = shared by all staff. */
  tip: z
    .object({ amount: z.coerce.number().min(0).max(100_000_000), staffUserId: z.string().uuid().optional().nullable() })
    .optional()
    .nullable(),
  /** Payments, e.g. 60 cash + 40 card. Only cash may go over the bill (change). Empty only when nothing is due. */
  payments: z
    .array(z.object({
      paymentTypeId: z.string().uuid('Choose a payment type'),
      amount: z.coerce.number().positive('Must be more than 0').max(100_000_000),
      reference: optionalText(100),
    }))
    .max(10),
  notes: optionalText(500),
});
export const posCancelSchema = z.object({
  reason: z.string().trim().max(300, 'Max 300 characters').nullish().transform((v) => v || null),
});

export type PosSaleInput = z.input<typeof posSaleSchema>;

// ---- Loyalty Stamps --------------------------------------------------------------------------

export const loyaltySettingsSchema = z.object({
  rewards: z
    .array(z.object({
      stamps: z.coerce.number({ error: 'Must be a number' }).int('Whole number').min(1, 'At least 1').max(100, 'Max 100'),
      percent: z.coerce.number({ error: 'Must be a number' }).min(1, 'At least 1%').max(100, 'Max 100%'),
    }))
    .min(1, 'Add at least one reward.')
    .max(6, 'Up to 6 rewards.')
    .refine((r) => new Set(r.map((x) => x.stamps)).size === r.length, 'Each reward needs a different number of stamps.')
    .transform((r) => [...r].sort((a, b) => a.stamps - b.stamps)),
});
export const loyaltyAdjustSchema = z.object({
  /** Stamps to add (positive) or take away (negative). */
  change: z.coerce.number({ error: 'Must be a number' }).int('Whole number').min(-100).max(100).refine((v) => v !== 0, 'Enter how many stamps'),
  reason: z.string().trim().min(2, 'Enter the reason').max(300),
});

// ---------------------------------------------------------------- public website (sign up, contact)
export const signupSchema = z.object({
  businessName: z.string().trim().min(2, 'Enter your business name').max(150),
  fullName: z.string().trim().min(2, 'Enter your name').max(150),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  phone: optionalText(40),
});
export const signupCompleteSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});
export const contactSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(150),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  phone: optionalText(40),
  message: z.string().trim().min(5, 'Enter a message').max(5000),
});
