/**
 * Demo data. Safe to run on an empty database only (use `pnpm db:reset` to start over).
 *
 *   Platform:  admin@bizerp.local / Admin@12345 (Super Admin), support@bizerp.local / Support@12345
 *   Companies: ACME (Acme Retail, 4 branches, Business plan, active)
 *              GLOBEX (Globex Foods, 3 branches, Enterprise plan, trial)
 *   All company users: password Demo@12345
 */
import { and, eq, sql } from 'drizzle-orm';
import { hashPassword } from '../../core/crypto';
import { pool, schema, withSystem, type Tx } from '../../core/db';
import { provisionTenant } from '../../modules/platform/provisioning';
import { syncModuleRegistry } from '../../modules/registry/sync';

export const DEMO_PASSWORD = 'Demo@12345';

interface DemoUser {
  key: string;
  fullName: string;
  username: string;
  role: string;
  branches: string[] | 'all';
  status?: 'active' | 'inactive';
}

async function addBranches(tx: Tx, tenantId: string, list: { name: string; code: string; address: string; phone: string }[]) {
  const out: Record<string, string> = {};
  for (const b of list) {
    const [row] = await tx.insert(schema.branches).values({ tenantId, ...b, status: 'active', openingDate: '2025-01-15' }).returning();
    out[b.code] = row.id;
  }
  return out;
}

async function addUsers(tx: Tx, tenantId: string, domain: string, roleIds: Record<string, string>, branchIds: Record<string, string>, list: DemoUser[]) {
  const hash = await hashPassword(DEMO_PASSWORD);
  const out: Record<string, string> = {};
  for (const u of list) {
    const [row] = await tx
      .insert(schema.users)
      .values({
        tenantId, fullName: u.fullName, username: u.username, email: `${u.username}@${domain}`, phone: '+1 555 0100',
        passwordHash: hash, status: u.status ?? 'active', allBranches: u.branches === 'all',
      })
      .returning();
    out[u.key] = row.id;
    await tx.insert(schema.userRoles).values({ tenantId, userId: row.id, roleId: roleIds[u.role] });
    if (u.branches !== 'all') {
      for (const code of u.branches) await tx.insert(schema.userBranchAccess).values({ tenantId, userId: row.id, branchId: branchIds[code] });
    }
  }
  return out;
}

async function fakeLogins(tx: Tx, tenantId: string, userIds: string[]) {
  for (let d = 13; d >= 0; d--) {
    const n = 2 + ((d * 7) % 5);
    for (let i = 0; i < n; i++) {
      const userId = userIds[(d + i) % userIds.length];
      await tx.insert(schema.loginHistory).values({
        tenantId, actorType: 'user', userId, identifier: 'demo', success: true, ip: '127.0.0.1', userAgent: 'Demo seed',
        createdAt: sql`now() - make_interval(days => ${d}, hours => ${i})` as never,
      });
    }
  }
}

export async function seed() {
  await syncModuleRegistry();
  return withSystem(async (tx) => {
    const existing = await tx.select().from(schema.tenants).limit(1);
    if (existing.length) throw new Error('Database already has data. Run `pnpm db:reset` first.');

    // Platform staff
    await tx.insert(schema.platformUsers).values([
      { fullName: 'Platform Admin', email: 'admin@bizerp.local', role: 'super_admin', passwordHash: await hashPassword(process.env.SEED_ADMIN_PASSWORD || 'Admin@12345') },
      { fullName: 'Support Agent', email: 'support@bizerp.local', role: 'support', passwordHash: await hashPassword(process.env.SEED_SUPPORT_PASSWORD || 'Support@12345') },
    ]);

    // Plans
    const plans = await tx
      .insert(schema.subscriptionPlans)
      .values([
        { name: 'Starter', code: 'STARTER', description: 'For a single shop getting started.', monthlyPrice: '19.00', annualPrice: '190.00', maxBranches: 2, maxUsers: 5, trialDays: 14, durationMonths: 1, sortOrder: 1 },
        { name: 'Business', code: 'BUSINESS', description: 'For growing businesses with several branches.', monthlyPrice: '49.00', annualPrice: '490.00', maxBranches: 5, maxUsers: 25, trialDays: 14, durationMonths: 1, sortOrder: 2 },
        { name: 'Enterprise', code: 'ENTERPRISE', description: 'For large chains with many locations.', monthlyPrice: '149.00', annualPrice: '1490.00', maxBranches: 50, maxUsers: 500, trialDays: 30, durationMonths: 1, sortOrder: 3 },
      ])
      .returning();
    const plan = Object.fromEntries(plans.map((p) => [p.code, p.id]));
    await tx.insert(schema.planModules).values([
      { planId: plan.STARTER, moduleKey: 'pos' },
      { planId: plan.STARTER, moduleKey: 'loyalty' },
      { planId: plan.BUSINESS, moduleKey: 'loyalty' },
      { planId: plan.ENTERPRISE, moduleKey: 'loyalty' },
      { planId: plan.BUSINESS, moduleKey: 'pos' },
      { planId: plan.BUSINESS, moduleKey: 'inventory' },
      { planId: plan.ENTERPRISE, moduleKey: 'pos' },
      { planId: plan.ENTERPRISE, moduleKey: 'inventory' },
      { planId: plan.ENTERPRISE, moduleKey: 'accounting' },
    ]);

    // ---------------- Company A: Acme Retail
    const acme = await provisionTenant(tx, {
      name: 'Acme Retail', code: 'ACME', contactPerson: 'Alice Owner', phone: '+1 555 0101', email: 'info@acme.test',
      address: '12 Market Street, Springfield', country: 'United States', currency: 'USD', timezone: 'America/New_York',
      planId: plan.BUSINESS, subscriptionStatus: 'active', billingCycle: 'annual', registeredAt: '2025-01-10',
      owner: { fullName: 'Alice Owner', username: 'acme.owner', email: 'owner@acme.test', password: DEMO_PASSWORD },
    });
    await tx.update(schema.branches).set({ name: 'Head Office', code: 'HQ', address: '12 Market Street' }).where(eq(schema.branches.id, acme.mainBranch.id));
    const acmeBranches: Record<string, string> = {
      HQ: acme.mainBranch.id,
      ...(await addBranches(tx, acme.tenant.id, [
        { name: 'Downtown Store', code: 'DT', address: '45 Main Ave', phone: '+1 555 0111' },
        { name: 'Mall Outlet', code: 'MALL', address: 'City Mall, Level 2', phone: '+1 555 0112' },
        { name: 'Airport Kiosk', code: 'AIR', address: 'Terminal 1', phone: '+1 555 0113' },
      ])),
    };
    const acmeUsers = await addUsers(tx, acme.tenant.id, 'acme.test', acme.roleIds, acmeBranches, [
      { key: 'manager', fullName: 'Mark Manager', username: 'acme.manager', role: 'Manager', branches: 'all' },
      { key: 'bmDowntown', fullName: 'Dana Downtown', username: 'acme.bm.downtown', role: 'Branch Manager', branches: ['DT'] },
      { key: 'bmMallAir', fullName: 'Max Mall', username: 'acme.bm.mall', role: 'Branch Manager', branches: ['MALL', 'AIR'] },
      { key: 'cashier', fullName: 'Casey Cashier', username: 'acme.cashier', role: 'Cashier', branches: ['DT'] },
      { key: 'cashierMall', fullName: 'Mia Cashier', username: 'acme.cashier.mall', role: 'Cashier', branches: ['MALL'] },
      { key: 'accountant', fullName: 'Avery Accounts', username: 'acme.accountant', role: 'Accountant', branches: 'all' },
      { key: 'stock', fullName: 'Ivan Inventory', username: 'acme.stock', role: 'Inventory Staff', branches: ['HQ', 'DT'] },
      { key: 'former', fullName: 'Former Employee', username: 'acme.former', role: 'Cashier', branches: ['AIR'], status: 'inactive' },
    ]);
    await tx.update(schema.branches).set({ managerUserId: acmeUsers.bmDowntown }).where(eq(schema.branches.id, acmeBranches.DT));
    await tx.update(schema.branches).set({ managerUserId: acmeUsers.bmMallAir }).where(and(eq(schema.branches.tenantId, acme.tenant.id), sql`${schema.branches.id} in (${acmeBranches.MALL}, ${acmeBranches.AIR})`));
    await fakeLogins(tx, acme.tenant.id, [acme.owner.id, ...Object.values(acmeUsers)]);

    // ---------------- Company B: Globex Foods
    const globex = await provisionTenant(tx, {
      name: 'Globex Foods', code: 'GLOBEX', contactPerson: 'Gary Owner', phone: '+44 20 5550 0200', email: 'hello@globex.test',
      address: '1 Riverside Road, London', country: 'United Kingdom', currency: 'GBP', timezone: 'Europe/London',
      planId: plan.ENTERPRISE, subscriptionStatus: 'trial', billingCycle: 'monthly', registeredAt: '2026-11-01',
      owner: { fullName: 'Gary Owner', username: 'globex.owner', email: 'owner@globex.test', password: DEMO_PASSWORD },
    });
    await tx.update(schema.branches).set({ name: 'Central Kitchen', code: 'CK' }).where(eq(schema.branches.id, globex.mainBranch.id));
    const globexBranches: Record<string, string> = {
      CK: globex.mainBranch.id,
      ...(await addBranches(tx, globex.tenant.id, [
        { name: 'Soho Cafe', code: 'SOHO', address: '8 Dean Street', phone: '+44 20 5550 0201' },
        { name: 'Camden Cafe', code: 'CAMDEN', address: '22 High Street', phone: '+44 20 5550 0202' },
      ])),
    };
    const globexUsers = await addUsers(tx, globex.tenant.id, 'globex.test', globex.roleIds, globexBranches, [
      { key: 'manager', fullName: 'Grace Manager', username: 'globex.manager', role: 'Manager', branches: 'all' },
      { key: 'bmSoho', fullName: 'Sam Soho', username: 'globex.bm.soho', role: 'Branch Manager', branches: ['SOHO'] },
      { key: 'supervisor', fullName: 'Sue Supervisor', username: 'globex.supervisor', role: 'Supervisor', branches: ['CAMDEN'] },
      { key: 'cashier', fullName: 'Carl Cashier', username: 'globex.cashier', role: 'Cashier', branches: ['SOHO'] },
      { key: 'accountant', fullName: 'Alex Ledger', username: 'globex.accountant', role: 'Accountant', branches: 'all' },
    ]);
    await tx.update(schema.branches).set({ managerUserId: globexUsers.bmSoho }).where(eq(schema.branches.id, globexBranches.SOHO));
    await fakeLogins(tx, globex.tenant.id, [globex.owner.id, ...Object.values(globexUsers)]);

    // Announcement to every company, and one for Acme only.
    await tx.insert(schema.notifications).values([
      { audience: 'tenants', title: 'Welcome to Biz ERP', body: 'Your workspace is ready. New business modules will appear here as they launch.', createdBy: 'Platform Admin' },
      { audience: 'tenants', tenantId: acme.tenant.id, title: 'Annual plan renewed', body: 'Your Business plan is active for another year.', createdBy: 'Platform Admin' },
    ]);
    for (const t of [acme, globex]) {
      await tx.insert(schema.auditLogs).values({ tenantId: t.tenant.id, actorType: 'system', actorName: 'System', action: 'tenant.create', entityType: 'tenant', entityId: t.tenant.id, summary: `Company ${t.tenant.name} created` });
    }

    return { acme: { tenant: acme.tenant, branches: acmeBranches, users: { owner: acme.owner.id, ...acmeUsers } as Record<string, string>, roleIds: acme.roleIds }, globex: { tenant: globex.tenant, branches: globexBranches, users: { owner: globex.owner.id, ...globexUsers } as Record<string, string>, roleIds: globex.roleIds }, plans: plan };
  });
}

if (/seed(\/index\.ts|\.js)$/.test(process.argv[1] ?? '')) {
  seed()
    .then(() => {
      console.log('Demo data created. Platform admin: admin@bizerp.local / Admin@12345. Company users: password Demo@12345.');
      return pool.end();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
