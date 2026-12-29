/**
 * Tenant provisioning: creates a company with everything it needs in one transaction:
 * settings, subscription, plan modules, role templates, a main branch and the owner account.
 * Used by "Create New Company" and by the demo seed.
 */
import { ALL_PERMISSION_KEYS, DEFAULT_PAYMENT_TYPES, getModule } from '@biz/shared';
import { eq } from 'drizzle-orm';
import { hashPassword } from '../../core/crypto';
import { schema, type Tx } from '../../core/db';
import { ROLE_TEMPLATES } from '../roles/templates';

export interface ProvisionInput {
  name: string;
  code: string;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  country?: string | null;
  currency: string;
  timezone: string;
  notes?: string | null;
  planId: string;
  subscriptionStatus: 'trial' | 'active';
  billingCycle: 'monthly' | 'annual';
  owner: { fullName: string; username: string; email: string; password: string };
  registeredAt?: string;
}

/** Must run inside withSystem (it writes across a brand-new tenant). */
export async function provisionTenant(tx: Tx, input: ProvisionInput) {
  const [plan] = await tx.select().from(schema.subscriptionPlans).where(eq(schema.subscriptionPlans.id, input.planId));
  if (!plan) throw new Error('Plan not found');

  const [tenant] = await tx
    .insert(schema.tenants)
    .values({
      name: input.name, code: input.code.toUpperCase(), contactPerson: input.contactPerson, phone: input.phone, email: input.email,
      address: input.address, country: input.country, currency: input.currency, timezone: input.timezone, notes: input.notes,
      ...(input.registeredAt ? { registeredAt: input.registeredAt } : {}),
    })
    .returning();
  await tx.insert(schema.tenantSettings).values({ tenantId: tenant.id });

  const now = new Date();
  const trial = input.subscriptionStatus === 'trial';
  const months = input.billingCycle === 'annual' ? 12 : plan.durationMonths;
  const end = new Date(now);
  if (trial) end.setDate(end.getDate() + plan.trialDays);
  else end.setMonth(end.getMonth() + months);
  await tx.insert(schema.subscriptions).values({
    tenantId: tenant.id, planId: plan.id, status: input.subscriptionStatus, billingCycle: input.billingCycle,
    trialEndsAt: trial ? end : null, currentPeriodStart: now, currentPeriodEnd: end,
  });

  const planMods = await tx.select().from(schema.planModules).where(eq(schema.planModules.planId, plan.id));
  if (planMods.length) {
    await tx.insert(schema.tenantModules).values(planMods.map((m) => ({ tenantId: tenant.id, moduleKey: m.moduleKey, enabled: !getModule(m.moduleKey)?.optIn })));
  }

  const roleIds: Record<string, string> = {};
  await tx.insert(schema.paymentTypes).values(DEFAULT_PAYMENT_TYPES.map((p) => ({ ...p, tenantId: tenant.id })));
  for (const t of ROLE_TEMPLATES) {
    const [r] = await tx.insert(schema.roles).values({ tenantId: tenant.id, name: t.name, description: t.description, isTemplate: true }).returning();
    roleIds[t.name] = r.id;
    const keys = t.permissions.filter((k) => ALL_PERMISSION_KEYS.has(k));
    if (keys.length) await tx.insert(schema.rolePermissions).values(keys.map((permissionKey) => ({ tenantId: tenant.id, roleId: r.id, permissionKey })));
  }

  const [owner] = await tx
    .insert(schema.users)
    .values({
      tenantId: tenant.id, fullName: input.owner.fullName, username: input.owner.username, email: input.owner.email,
      passwordHash: await hashPassword(input.owner.password), isOwner: true, allBranches: true,
    })
    .returning();
  await tx.insert(schema.userRoles).values({ tenantId: tenant.id, userId: owner.id, roleId: roleIds.Administrator });

  const [mainBranch] = await tx
    .insert(schema.branches)
    .values({ tenantId: tenant.id, name: 'Main Branch', code: 'MAIN', status: 'active', managerUserId: owner.id, openingDate: now.toISOString().slice(0, 10) })
    .returning();

  return { tenant, owner, mainBranch, roleIds, plan };
}
