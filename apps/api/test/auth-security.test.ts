/** Authentication, sessions, CSRF, lockout, password reset and account status restrictions. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/core/db';
import { outbox } from '../src/core/mailer';
import { api, freshDb, login, makeApp, platformLogin, type Seed } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let seed: Seed;
const anon = (url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { 'x-requested-with': 't' }, payload: payload as any });

beforeAll(async () => {
  seed = await freshDb();
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('login and sessions', () => {
  it('rejects a wrong password with a generic message and records it', async () => {
    const res = await anon('/api/auth/login', { companyCode: 'ACME', identifier: 'acme.owner', password: 'wrong' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.message).toBe('Invalid company code, username or password.');
    const unknown = await anon('/api/auth/login', { companyCode: 'NOPE', identifier: 'acme.owner', password: 'wrong' });
    expect(unknown.json().error.message).toBe(res.json().error.message);
    const owner = api(app, await login(app, 'ACME', 'acme.owner'));
    const hist = (await owner.get('/api/activity/logins?status=failed')).json();
    expect(hist.items.some((h: any) => h.reason === 'bad_password')).toBe(true);
  });

  it('sets an httpOnly SameSite cookie and never returns password hashes', async () => {
    const res = await anon('/api/auth/login', { companyCode: 'acme', identifier: 'owner@acme.test', password: 'Demo@12345' });
    expect(res.statusCode).toBe(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const s = await login(app, 'ACME', 'acme.owner');
    const users = await api(app, s).get('/api/users?pageSize=100');
    expect(users.body).not.toMatch(/passwordHash|\$argon2/);
  });

  it('logout revokes the session on the server', async () => {
    const s = await login(app, 'ACME', 'acme.manager');
    const c = api(app, s);
    expect((await c.post('/api/auth/logout')).statusCode).toBe(200);
    expect((await c.get('/api/auth/me')).statusCode).toBe(401);
  });

  it('rejects requests without a session', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/branches' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/branches', headers: { cookie: 'biz_sid=forged-token' } })).statusCode).toBe(401);
  });

  it('locks the account after too many failed attempts', async () => {
    for (let i = 0; i < 5; i++) await anon('/api/auth/login', { companyCode: 'GLOBEX', identifier: 'globex.supervisor', password: 'bad' });
    const res = await anon('/api/auth/login', { companyCode: 'GLOBEX', identifier: 'globex.supervisor', password: 'Demo@12345' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toMatch(/locked/);
  });

  it('blocks inactive users', async () => {
    const res = await anon('/api/auth/login', { companyCode: 'ACME', identifier: 'acme.former', password: 'Demo@12345' });
    expect(res.statusCode).toBe(403);
  });

  it('deactivating a user ends their live sessions', async () => {
    const victim = api(app, await login(app, 'ACME', 'acme.accountant'));
    const owner = api(app, await login(app, 'ACME', 'acme.owner'));
    expect((await owner.patch(`/api/users/${seed.acme.users.accountant}/status`, { status: 'inactive' })).statusCode).toBe(200);
    expect((await victim.get('/api/auth/me')).statusCode).toBe(401);
    await owner.patch(`/api/users/${seed.acme.users.accountant}/status`, { status: 'active' });
  });
});

describe('CSRF protection', () => {
  it('refuses a state change without the CSRF token', async () => {
    const s = await login(app, 'ACME', 'acme.owner');
    const res = await app.inject({ method: 'PUT', url: '/api/company', headers: { cookie: s.cookie }, payload: { name: 'Hijacked' } });
    expect(res.statusCode).toBe(403);
    const wrong = await app.inject({ method: 'PUT', url: '/api/company', headers: { cookie: s.cookie, 'x-csrf-token': 'nope' }, payload: { name: 'Hijacked' } });
    expect(wrong.statusCode).toBe(403);
  });

  it('lets the password reset form work while signed in elsewhere (e.g. platform admin tab)', async () => {
    const p = await platformLogin(app);
    const res = await app.inject({ method: 'POST', url: '/api/auth/forgot-password', headers: { cookie: p.cookie, 'x-requested-with': 't' }, payload: { companyCode: 'ACME', email: 'owner@acme.test' } });
    expect(res.statusCode).toBe(200);
    const noHeader = await app.inject({ method: 'POST', url: '/api/auth/forgot-password', headers: { cookie: p.cookie }, payload: { companyCode: 'ACME', email: 'owner@acme.test' } });
    expect(noHeader.statusCode).toBe(403);
  });

  it('refuses anonymous posts without the custom header', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { companyCode: 'ACME', identifier: 'acme.owner', password: 'Demo@12345' } });
    expect(res.statusCode).toBe(403);
  });
});

describe('input validation', () => {
  it('returns field errors for bad input', async () => {
    const owner = api(app, await login(app, 'ACME', 'acme.owner'));
    const res = await owner.post('/api/branches', { name: '', code: 'bad code!' });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().error.details.fields)).toEqual(expect.arrayContaining(['name', 'code']));
    expect((await owner.get('/api/branches/not-a-uuid')).statusCode).toBe(404);
  });
});

describe('passwords', () => {
  it('admin reset forces a password change before anything else', async () => {
    const owner = api(app, await login(app, 'ACME', 'acme.owner'));
    expect((await owner.post(`/api/users/${seed.acme.users.stock}/reset-password`, { newPassword: 'Temp@12345' })).statusCode).toBe(200);
    const s = await login(app, 'ACME', 'acme.stock', 'Temp@12345');
    expect(s.me.user.mustChangePassword).toBe(true);
    const c = api(app, s);
    expect((await c.get('/api/dashboard')).statusCode).toBe(403);
    expect((await c.post('/api/auth/change-password', { currentPassword: 'Temp@12345', newPassword: 'Mine@12345' })).statusCode).toBe(200);
    expect((await c.get('/api/dashboard')).statusCode).toBe(200);
  });

  it('self-service reset: one-time token, no account enumeration', async () => {
    outbox.length = 0;
    const unknown = await anon('/api/auth/forgot-password', { companyCode: 'ACME', email: 'nobody@acme.test' });
    const known = await anon('/api/auth/forgot-password', { companyCode: 'ACME', email: 'acme.cashier@acme.test' });
    expect(unknown.json()).toEqual(known.json());
    expect(outbox).toHaveLength(1);
    const token = outbox[0].text.match(/token=([\w-]+)/)![1];
    expect((await anon('/api/auth/reset-password', { token, newPassword: 'Reset@12345' })).statusCode).toBe(200);
    expect((await anon('/api/auth/reset-password', { token, newPassword: 'Again@12345' })).statusCode).toBe(400);
    await login(app, 'ACME', 'acme.cashier', 'Reset@12345');
  });
});

describe('company status and subscription', () => {
  it('suspending a company signs its users out and blocks login; reactivating restores it', async () => {
    const g = api(app, await login(app, 'GLOBEX', 'globex.manager'));
    const platform = api(app, await platformLogin(app));
    expect((await platform.patch(`/api/platform/tenants/${seed.globex.tenant.id}/status`, { status: 'suspended', reason: 'Test' })).statusCode).toBe(200);
    expect((await g.get('/api/auth/me')).statusCode).toBe(401);
    const res = await anon('/api/auth/login', { companyCode: 'GLOBEX', identifier: 'globex.manager', password: 'Demo@12345' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toMatch(/suspended/);
    await platform.patch(`/api/platform/tenants/${seed.globex.tenant.id}/status`, { status: 'active' });
    await login(app, 'GLOBEX', 'globex.manager');
  });

  it('an expired subscription lets only the owner in, with a minimal set of pages', async () => {
    const platform = api(app, await platformLogin(app));
    const res = await platform.put(`/api/platform/subscriptions/tenant/${seed.globex.tenant.id}`, { planId: seed.plans.ENTERPRISE, status: 'expired', billingCycle: 'monthly', currentPeriodEnd: '2026-01-01' });
    expect(res.statusCode).toBe(200);
    const staff = await anon('/api/auth/login', { companyCode: 'GLOBEX', identifier: 'globex.manager', password: 'Demo@12345' });
    expect(staff.statusCode).toBe(403);
    const o = await login(app, 'GLOBEX', 'globex.owner');
    expect(o.me.restricted).toBe(true);
    const c = api(app, o);
    expect((await c.get('/api/subscription')).statusCode).toBe(200);
    expect((await c.get('/api/users')).statusCode).toBe(403);
  });

  it('plan limits cap branches', async () => {
    const owner = api(app, await login(app, 'ACME', 'acme.owner'));
    expect((await owner.post('/api/branches', { name: 'Fifth', code: 'B5' })).statusCode).toBe(201);
    const sixth = await owner.post('/api/branches', { name: 'Sixth', code: 'B6' });
    expect(sixth.statusCode).toBe(402);
  });

  it('a company created by the platform is fully provisioned and its owner can sign in', async () => {
    const platform = api(app, await platformLogin(app));
    const res = await platform.post('/api/platform/tenants', {
      name: 'Initech Laundry', code: 'INITECH', currency: 'USD', timezone: 'UTC', planId: seed.plans.STARTER, subscriptionStatus: 'trial',
      owner: { fullName: 'Ida Owner', username: 'ida', email: 'ida@initech.test', password: 'Initech@123' },
    });
    expect(res.statusCode).toBe(201);
    const s = await login(app, 'INITECH', 'ida', 'Initech@123');
    expect(s.me.subscriptionStatus).toBe('trial');
    expect(s.me.branches).toHaveLength(1);
    const roles = (await api(app, s).get('/api/roles')).json();
    expect(roles.items.length).toBeGreaterThanOrEqual(7);
  });

  it('support staff can read but not change companies', async () => {
    const support = api(app, await platformLogin(app, 'support@bizerp.local', 'Support@12345'));
    expect((await support.get('/api/platform/tenants')).statusCode).toBe(200);
    expect((await support.patch(`/api/platform/tenants/${seed.acme.tenant.id}/status`, { status: 'suspended' })).statusCode).toBe(403);
  });
});
