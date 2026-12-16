/** Platform admin Apps page: activating an app shows it on company Apps pages; deactivating hides and disables it. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/core/db';
import { api, freshDb, login, makeApp, platformLogin } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let admin: ReturnType<typeof api>;
let owner: ReturnType<typeof api>;

beforeAll(async () => {
  await freshDb();
  app = await makeApp();
  admin = api(app, await platformLogin(app));
  owner = api(app, await login(app, 'ACME', 'acme.owner'));
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const tenantKeys = async () => ((await owner.get('/api/modules')).json().items as any[]).map((m) => m.key);

describe('platform Apps page', () => {
  it('lists every app, with released apps active and coming-soon apps inactive on a fresh install', async () => {
    const res = await admin.get('/api/platform/apps');
    expect(res.statusCode).toBe(200);
    const items = res.json().items as any[];
    const by = (k: string) => items.find((a) => a.key === k);
    expect(by('core').active).toBe(true);
    expect(by('pos').active).toBe(true);
    expect(by('restaurant').active).toBe(false);
    expect(await tenantKeys()).toContain('pos');
    expect(await tenantKeys()).not.toContain('restaurant');
  });

  it('shows an app on the company Apps page once activated', async () => {
    expect((await admin.put('/api/platform/apps/restaurant', { active: true })).statusCode).toBe(200);
    expect(await tenantKeys()).toContain('restaurant');
  });

  it('hides a deactivated app and turns it off for companies', async () => {
    expect((await admin.put('/api/platform/apps/pos', { active: false })).statusCode).toBe(200);
    expect(await tenantKeys()).not.toContain('pos');
    expect((await owner.put('/api/modules/pos', { enabled: true })).statusCode).toBe(400);
    const s = await login(app, 'ACME', 'acme.owner');
    expect(s.me.enabledModules ?? []).not.toContain('pos');
    expect((await admin.put('/api/platform/apps/pos', { active: true })).statusCode).toBe(200);
    expect(await tenantKeys()).toContain('pos');
    const again = await login(app, 'ACME', 'acme.owner');
    expect(JSON.stringify(again.me.navigation)).toContain('/apps/pos');
  });

  it('keeps core always active and refuses tenants', async () => {
    expect((await admin.put('/api/platform/apps/core', { active: false })).statusCode).toBe(400);
    expect((await owner.get('/api/platform/apps')).statusCode).toBe(403);
  });
});

describe('store Apps page for every role', () => {
  it('is shown to a cashier by default, read-only', async () => {
    const s = await login(app, 'ACME', 'acme.cashier');
    expect(JSON.stringify(s.me.navigation)).toContain('"/modules"');
    const c = api(app, s);
    const res = await c.get('/api/modules');
    expect(res.statusCode).toBe(200);
    expect((res.json().items as any[]).map((m) => m.key)).toContain('pos');
    expect((await c.put('/api/modules/pos', { enabled: false })).statusCode).toBe(403);
  });
});
