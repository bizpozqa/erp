/** Dynamic role permissions, enforced on the server, and protection against privilege escalation. */
import { P } from '@biz/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/core/db';
import { api, freshDb, login, makeApp, type Seed } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let seed: Seed;
let owner: ReturnType<typeof api>;

beforeAll(async () => {
  seed = await freshDb();
  app = await makeApp();
  owner = api(app, await login(app, 'ACME', 'acme.owner'));
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const navKeys = (nav: any[]): string[] => nav.flatMap((n) => [n.key, ...(n.children ? navKeys(n.children) : [])]);

describe('staff with limited permissions (Cashier)', () => {
  it('sees only permitted menus', async () => {
    const s = await login(app, 'ACME', 'acme.cashier');
    const keys = navKeys(s.me.navigation);
    expect(keys).not.toContain('dashboard'); // cashiers start on POS Billing
    expect(keys).toContain('pos');
    expect(keys).not.toContain('users');
    expect(keys).not.toContain('roles');
    expect(keys).not.toContain('settings-security');
  });

  it('is refused by every protected API it lacks', async () => {
    const c = api(app, await login(app, 'ACME', 'acme.cashier'));
    for (const url of ['/api/users', '/api/roles', '/api/branches', '/api/company', '/api/settings/security', '/api/activity/audit', '/api/modules']) {
      expect((await c.get(url)).statusCode, url).toBe(403);
    }
    expect((await c.post('/api/users', {})).statusCode).toBe(403);
    expect((await c.put('/api/company', { name: 'X' })).statusCode).toBe(403);
  });
});

describe('custom roles are fully dynamic', () => {
  it('a new role grants exactly its permissions, and changes apply immediately', async () => {
    const role = await owner.post('/api/roles', { name: 'Auditor', description: 'Reads logs', permissions: [P.dashboard.view, P.audit.view] });
    expect(role.statusCode).toBe(201);
    const roleId = role.json().id;
    await owner.put(`/api/users/${seed.acme.users.cashier}`, { roleIds: [roleId] });
    const s = api(app, await login(app, 'ACME', 'acme.cashier'));
    expect((await s.get('/api/activity/audit')).statusCode).toBe(200);
    expect((await s.get('/api/users')).statusCode).toBe(403);

    await owner.put(`/api/roles/${roleId}`, { name: 'Auditor', permissions: [P.dashboard.view, P.users.view] });
    expect((await s.get('/api/activity/audit')).statusCode).toBe(403);
    expect((await s.get('/api/users')).statusCode).toBe(200);
  });

  it('rejects unknown permission keys', async () => {
    expect((await owner.post('/api/roles', { name: 'Bad', permissions: ['core.everything.godmode'] })).statusCode).toBe(400);
  });

  it('refuses to delete a role that users still hold', async () => {
    expect((await owner.del(`/api/roles/${seed.acme.roleIds.Manager}`)).statusCode).toBe(409);
  });
});

describe('privilege escalation is blocked', () => {
  it('a branch manager cannot assign a role with more permissions than they have', async () => {
    const bm = api(app, await login(app, 'ACME', 'acme.bm.downtown'));
    const res = await bm.put(`/api/users/${seed.acme.users.stock}`, { roleIds: [seed.acme.roleIds.Administrator] });
    expect(res.statusCode).toBe(403);
  });

  it('a manager cannot create a role with permissions they lack', async () => {
    const m = api(app, await login(app, 'ACME', 'acme.manager'));
    // Manager has roles.view only, so cannot create roles at all.
    expect((await m.post('/api/roles', { name: 'Escalate', permissions: [P.settingsSecurity.edit] })).statusCode).toBe(403);
  });

  it('a user cannot change their own roles or status', async () => {
    const m = api(app, await login(app, 'ACME', 'acme.manager'));
    expect((await m.patch(`/api/users/${seed.acme.users.manager}/status`, { status: 'inactive' })).statusCode).toBe(403);
  });

  it('nobody but the owner can change the owner account', async () => {
    const m = api(app, await login(app, 'ACME', 'acme.manager'));
    expect((await m.put(`/api/users/${seed.acme.users.owner}`, { fullName: 'Taken Over' })).statusCode).toBe(403);
    expect((await m.post(`/api/users/${seed.acme.users.owner}/reset-password`, { newPassword: 'Taken@12345' })).statusCode).toBe(403);
  });
});

describe('modules gate permissions', () => {
  it('disabling a module removes its menu and permissions', async () => {
    const before = await login(app, 'ACME', 'acme.cashier.mall');
    expect(navKeys(before.me.navigation)).toContain('pos');
    expect((await owner.put('/api/modules/pos', { enabled: false })).statusCode).toBe(200);
    const after = (await api(app, before).get('/api/auth/me')).json();
    expect(navKeys(after.navigation)).not.toContain('pos');
    expect(after.permissions).not.toContain('pos.module.view');
    await owner.put('/api/modules/pos', { enabled: true });
  });

  it('a module outside the plan cannot be enabled', async () => {
    const res = await owner.put('/api/modules/accounting', { enabled: true });
    expect(res.statusCode).toBe(403);
  });

  it('a coming-soon module cannot be enabled', async () => {
    expect((await owner.put('/api/modules/hr', { enabled: true })).statusCode).toBe(400);
  });
});

describe('audit trail', () => {
  it('records who changed what, with before and after values', async () => {
    await owner.put(`/api/branches/${seed.acme.branches.AIR}`, { name: 'Airport Kiosk T1', code: 'AIR', status: 'active' });
    const logs = (await owner.get('/api/activity/audit?search=Airport')).json();
    const entry = logs.items.find((l: any) => l.action === 'branch.update');
    expect(entry.actorName).toBe('Alice Owner');
    expect(entry.changes.name).toEqual({ from: 'Airport Kiosk', to: 'Airport Kiosk T1' });
  });
});
