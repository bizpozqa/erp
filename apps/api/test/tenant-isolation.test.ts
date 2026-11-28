/**
 * Company A (Acme) must never read or change Company B's (Globex) data, whatever IDs or
 * tenant fields it sends, and the database itself must refuse cross-tenant access.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { pool } from '../src/core/db';
import { api, freshDb, login, makeApp, platformLogin, type Seed } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let seed: Seed;
let acme: ReturnType<typeof api>;

beforeAll(async () => {
  seed = await freshDb();
  app = await makeApp();
  acme = api(app, await login(app, 'ACME', 'acme.owner'));
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('API tenant isolation', () => {
  it('lists only the caller company branches and users', async () => {
    const branches = (await acme.get('/api/branches')).json();
    expect(branches.total).toBe(4);
    expect(branches.items.map((b: any) => b.code).sort()).toEqual(['AIR', 'DT', 'HQ', 'MALL']);
    const users = (await acme.get('/api/users?pageSize=100')).json();
    expect(users.items.every((u: any) => u.tenantId === seed.acme.tenant.id)).toBe(true);
    expect(JSON.stringify(users)).not.toContain('globex');
  });

  it('returns 404 for another company branch by ID (read, edit, delete)', async () => {
    const id = seed.globex.branches.SOHO;
    expect((await acme.get(`/api/branches/${id}`)).statusCode).toBe(404);
    expect((await acme.put(`/api/branches/${id}`, { name: 'Hacked', code: 'HACK' })).statusCode).toBe(404);
    expect((await acme.del(`/api/branches/${id}`)).statusCode).toBe(404);
  });

  it('returns 404 for another company user by ID (read, edit, status, reset, history)', async () => {
    const id = seed.globex.users.cashier;
    expect((await acme.get(`/api/users/${id}`)).statusCode).toBe(404);
    expect((await acme.put(`/api/users/${id}`, { fullName: 'Hacked' })).statusCode).toBe(404);
    expect((await acme.patch(`/api/users/${id}/status`, { status: 'inactive' })).statusCode).toBe(404);
    expect((await acme.post(`/api/users/${id}/reset-password`, { newPassword: 'Hacked@12345' })).statusCode).toBe(404);
    expect((await acme.get(`/api/users/${id}/login-history`)).statusCode).toBe(404);
    expect((await acme.del(`/api/users/${id}`)).statusCode).toBe(404);
  });

  it('returns 404 for another company role, and refuses to assign it', async () => {
    const globexAdmin = seed.globex.roleIds.Administrator;
    expect((await acme.get(`/api/roles/${globexAdmin}`)).statusCode).toBe(404);
    expect((await acme.put(`/api/roles/${globexAdmin}`, { name: 'Hacked role', permissions: [] })).statusCode).toBe(404);
    const res = await acme.put(`/api/users/${seed.acme.users.cashier}`, { roleIds: [globexAdmin] });
    expect(res.statusCode).toBe(400);
  });

  it('refuses to assign another company branch to a user', async () => {
    const res = await acme.put(`/api/users/${seed.acme.users.cashier}`, { branchIds: [seed.globex.branches.SOHO] });
    expect(res.statusCode).toBe(400);
  });

  it('ignores tenant IDs sent in the body or headers', async () => {
    const res = await acme.post('/api/branches', { name: 'Sneaky', code: 'SNK', tenantId: seed.globex.tenant.id });
    expect(res.statusCode).toBe(201);
    expect(res.json().tenantId).toBe(seed.acme.tenant.id);
    const spoof = await acme.get('/api/company', { 'x-tenant-id': seed.globex.tenant.id });
    expect(spoof.json().code).toBe('ACME');
  });

  it('keeps Globex data unchanged after all attempts', async () => {
    const globex = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    const b = (await globex.get(`/api/branches/${seed.globex.branches.SOHO}`)).json();
    expect(b.name).toBe('Soho Cafe');
    const u = (await globex.get(`/api/users/${seed.globex.users.cashier}`)).json();
    expect(u.fullName).toBe('Carl Cashier');
    expect(u.status).toBe('active');
    expect((await globex.get('/api/branches')).json().total).toBe(3);
  });

  it('cannot sign in to another company with valid credentials of this one', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-requested-with': 't' }, payload: { companyCode: 'GLOBEX', identifier: 'acme.owner', password: 'Demo@12345' } });
    expect(res.statusCode).toBe(401);
  });

  it('separates platform and company areas', async () => {
    expect((await acme.get('/api/platform/tenants')).statusCode).toBe(403);
    const platform = api(app, await platformLogin(app));
    expect((await platform.get('/api/branches')).statusCode).toBe(403);
    expect((await platform.get('/api/platform/tenants')).json().total).toBe(2);
  });
});

describe('Database-level isolation (Row-Level Security)', () => {
  const client = () => new pg.Client({ connectionString: process.env.DATABASE_URL });

  it('shows no tenant rows without a tenant context', async () => {
    const c = client();
    await c.connect();
    const r = await c.query('select count(*)::int as n from users');
    const t = await c.query('select count(*)::int as n from tenants');
    await c.end();
    expect(r.rows[0].n).toBe(0);
    expect(t.rows[0].n).toBe(0);
  });

  it('shows only one tenant rows inside its context, even with no WHERE clause', async () => {
    const c = client();
    await c.connect();
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [seed.acme.tenant.id]);
    const r = await c.query('select distinct tenant_id from users');
    const b = await c.query('select count(*)::int as n from branches where id = $1', [seed.globex.branches.SOHO]);
    await c.query('rollback');
    await c.end();
    expect(r.rows.map((x) => x.tenant_id)).toEqual([seed.acme.tenant.id]);
    expect(b.rows[0].n).toBe(0);
  });

  it('refuses to write rows for another tenant', async () => {
    const c = client();
    await c.connect();
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [seed.acme.tenant.id]);
    await expect(
      c.query(`insert into branches (tenant_id, name, code) values ($1, 'Injected', 'INJ')`, [seed.globex.tenant.id]),
    ).rejects.toThrow(/row-level security/);
    await c.query('rollback');
    const upd = await (async () => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [seed.acme.tenant.id]);
      const r = await c.query(`update users set full_name = 'X' where tenant_id = $1`, [seed.globex.tenant.id]);
      await c.query('rollback');
      return r.rowCount;
    })();
    await c.end();
    expect(upd).toBe(0);
  });

  it('refuses links between companies even in system context (composite foreign keys)', async () => {
    const c = client();
    await c.connect();
    await c.query('begin');
    await c.query(`select set_config('app.bypass', 'on', true)`);
    await expect(
      c.query('insert into user_branch_access (tenant_id, user_id, branch_id) values ($1, $2, $3)', [seed.acme.tenant.id, seed.acme.users.cashier, seed.globex.branches.SOHO]),
    ).rejects.toThrow(/foreign key/);
    await c.query('rollback');
    await c.end();
  });

  it('runs as a role that cannot bypass RLS', async () => {
    const c = client();
    await c.connect();
    const r = await c.query('select rolsuper, rolbypassrls from pg_roles where rolname = current_user');
    await c.end();
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });
});
