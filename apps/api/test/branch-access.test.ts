/** Branch-level restrictions for branch managers and staff. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/core/db';
import { api, freshDb, login, makeApp, type Seed } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let seed: Seed;

beforeAll(async () => {
  seed = await freshDb();
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('single-branch manager (Downtown only)', () => {
  let bm: ReturnType<typeof api>;
  let session: Awaited<ReturnType<typeof login>>;
  beforeAll(async () => {
    session = await login(app, 'ACME', 'acme.bm.downtown');
    bm = api(app, session);
  });

  it('has exactly one branch in the selector', () => {
    expect(session.me.branches.map((b: any) => b.code)).toEqual(['DT']);
    expect(session.me.allBranches).toBe(false);
    expect(session.me.activeBranchId).toBe(seed.acme.branches.DT);
  });

  it('sees only its branch in lists, and 404 for other branches', async () => {
    const list = (await bm.get('/api/branches')).json();
    expect(list.items.map((b: any) => b.code)).toEqual(['DT']);
    expect((await bm.get(`/api/branches/${seed.acme.branches.MALL}`)).statusCode).toBe(404);
    expect((await bm.put(`/api/branches/${seed.acme.branches.MALL}`, { name: 'Mall', code: 'MALL' })).statusCode).toBe(404);
  });

  it('cannot switch to an unassigned branch', async () => {
    const res = await bm.post('/api/auth/switch-branch', { branchId: seed.acme.branches.MALL });
    expect(res.statusCode).toBe(403);
    const other = await bm.post('/api/auth/switch-branch', { branchId: seed.globex.branches.SOHO });
    expect(other.statusCode).toBe(403);
  });

  it('sees only users of its branch (not the owner or company-wide staff)', async () => {
    const users = (await bm.get('/api/users?pageSize=100')).json();
    const names = users.items.map((u: any) => u.username).sort();
    expect(names).toEqual(['acme.bm.downtown', 'acme.cashier', 'acme.stock']);
    expect((await bm.get(`/api/users/${seed.acme.users.cashierMall}`)).statusCode).toBe(404);
    expect((await bm.get(`/api/users/${seed.acme.users.owner}`)).statusCode).toBe(404);
  });

  it('can create users only in its own branch', async () => {
    const base = { fullName: 'New Hire', email: 'hire@acme.test', password: 'Welcome@123', roleIds: [] };
    const bad = await bm.post('/api/users', { ...base, username: 'hire.mall', branchIds: [seed.acme.branches.MALL] });
    expect(bad.statusCode).toBe(403);
    const wide = await bm.post('/api/users', { ...base, username: 'hire.all', allBranches: true });
    expect(wide.statusCode).toBe(403);
    const ok = await bm.post('/api/users', { ...base, username: 'hire.dt', branchIds: [seed.acme.branches.DT] });
    expect(ok.statusCode).toBe(201);
  });

  it('keeps branches it cannot see when editing a user', async () => {
    // acme.stock works at HQ and DT; the DT manager edits their branches to DT only.
    const res = await bm.put(`/api/users/${seed.acme.users.stock}`, { branchIds: [seed.acme.branches.DT] });
    expect(res.statusCode).toBe(200);
    const owner = api(app, await login(app, 'ACME', 'acme.owner'));
    const u = (await owner.get(`/api/users/${seed.acme.users.stock}`)).json();
    expect(u.branches.map((b: any) => b.code).sort()).toEqual(['DT', 'HQ']);
  });

  it('cannot create or delete branches', async () => {
    expect((await bm.post('/api/branches', { name: 'Rogue', code: 'RG' })).statusCode).toBe(403);
    expect((await bm.del(`/api/branches/${seed.acme.branches.DT}`)).statusCode).toBe(403);
  });

  it('dashboard counts cover its branch only', async () => {
    const d = (await bm.get('/api/dashboard')).json();
    expect(d.cards.totalBranches).toBe(1);
  });
});

describe('multi-branch manager (Mall + Airport)', () => {
  it('can switch between its branches only', async () => {
    const s = await login(app, 'ACME', 'acme.bm.mall');
    const bm = api(app, s);
    expect(s.me.branches.map((b: any) => b.code).sort()).toEqual(['AIR', 'MALL']);
    const sw = await bm.post('/api/auth/switch-branch', { branchId: seed.acme.branches.AIR });
    expect(sw.statusCode).toBe(200);
    expect((await bm.get('/api/auth/me')).json().activeBranchId).toBe(seed.acme.branches.AIR);
    expect((await bm.post('/api/auth/switch-branch', { branchId: seed.acme.branches.HQ })).statusCode).toBe(403);
  });
});

describe('company-wide access', () => {
  it('manager sees and can switch to all branches', async () => {
    const s = await login(app, 'ACME', 'acme.manager');
    expect(s.me.allBranches).toBe(true);
    expect(s.me.branches).toHaveLength(4);
    expect((await api(app, s).post('/api/auth/switch-branch', { branchId: seed.acme.branches.AIR })).statusCode).toBe(200);
  });

  it('removing a branch from a user takes effect on their next request', async () => {
    const owner = api(app, await login(app, 'ACME', 'acme.owner'));
    const s = await login(app, 'ACME', 'acme.cashier.mall');
    expect(s.me.activeBranchId).toBe(seed.acme.branches.MALL);
    await owner.put(`/api/users/${seed.acme.users.cashierMall}`, { branchIds: [seed.acme.branches.AIR] });
    const me = (await api(app, s).get('/api/auth/me')).json();
    expect(me.branches.map((b: any) => b.code)).toEqual(['AIR']);
    expect(me.activeBranchId).toBe(seed.acme.branches.AIR);
  });
});
