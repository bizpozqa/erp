/** Master data: products, services, packages, and bulk delete / Excel import for them and users. */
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

let hardware: string;
let training: string;

describe('categories', () => {
  it('creates categories and lists them per kind', async () => {
    const h = await owner.post('/api/categories', { name: 'Hardware', appliesTo: 'product' });
    expect(h.statusCode).toBe(201);
    hardware = h.json().id;
    training = (await owner.post('/api/categories', { name: 'Training', appliesTo: 'service' })).json().id;
    await owner.post('/api/categories', { name: 'General' });
    expect((await owner.post('/api/categories', { name: 'hardware' })).statusCode).toBe(409);
    const forProducts = (await owner.get('/api/categories?for=product')).json().items.map((c: any) => c.name);
    expect(forProducts).toEqual(['General', 'Hardware']);
  });

  it('imports categories from Excel rows', async () => {
    const r = (await owner.post('/api/categories/import', { rows: [{ name: 'Bundles', appliesTo: 'Packages' }, { name: 'Odd', appliesTo: 'Cars' }] })).json();
    expect(r.results.map((x: any) => x.ok)).toEqual([true, false]);
  });
});

describe('products', () => {
  let id: string;
  it('creates, lists, searches and edits a product', async () => {
    expect((await owner.post('/api/products', { code: 'BPX', name: 'Wrong category', categoryId: training, price: 1 })).statusCode).toBe(400);
    const res = await owner.post('/api/products', { code: 'BP01', name: 'POS terminal', categoryId: hardware, unit: 'pcs', price: '2450.5', durationMinutes: 30 });
    expect(res.statusCode).toBe(201);
    id = res.json().id;
    expect(res.json().price).toBe('2450.50');
    expect(res.json().durationMinutes).toBeNull(); // not a product field
    expect((await owner.post('/api/products', { code: 'bp01', name: 'Duplicate', price: 1 })).statusCode).toBe(409);
    await owner.post('/api/products', { code: 'BP02', name: 'Receipt printer', categoryId: hardware, price: 650 });
    const found = (await owner.get('/api/products?search=printer')).json();
    expect(found.items.map((i: any) => i.code)).toEqual(['BP02']);
    const upd = await owner.put(`/api/products/${id}`, { code: 'BP01', name: 'POS terminal 15in', categoryId: hardware, price: 2400 });
    expect(upd.statusCode).toBe(200);
    expect(upd.json().name).toBe('POS terminal 15in');
    expect((await owner.get(`/api/products?categoryId=${hardware}`)).json().total).toBe(2);
    expect((await owner.get('/api/products?search=hardware')).json().items[0].category).toBe('Hardware');
    const cats = (await owner.get('/api/categories?search=Hardware')).json().items;
    expect(cats[0].itemCount).toBe(2);
    const del = await owner.del(`/api/categories/${hardware}`);
    expect(del.statusCode).toBe(409);
    expect((await owner.put(`/api/categories/${hardware}`, { name: 'Hardware', appliesTo: 'service' })).statusCode).toBe(409);
  });

  it('keeps product codes separate from service codes', async () => {
    expect((await owner.post('/api/services', { code: 'BP01', name: 'Same code, other kind', price: 10 })).statusCode).toBe(201);
  });

  it('is invisible to another company', async () => {
    const globex = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    expect((await globex.get('/api/products')).json().total).toBe(0);
    expect((await globex.get(`/api/products/${id}`)).statusCode).toBe(404);
    expect((await globex.del(`/api/products/${id}`)).statusCode).toBe(404);
  });

  it('needs the permission', async () => {
    const accountant = api(app, await login(app, 'ACME', 'acme.accountant'));
    expect((await accountant.get('/api/products')).statusCode).toBe(403);
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    expect((await cashier.get('/api/products')).statusCode).toBe(200);
    expect((await cashier.post('/api/products', { code: 'X1', name: 'Nope', price: 1 })).statusCode).toBe(403);
  });
});

describe('packages', () => {
  it('stores components by code and blocks deleting a product that a package uses', async () => {
    await owner.post('/api/services', { code: 'SV01', name: 'Installation', price: 250, durationMinutes: 120 });
    const bad = await owner.post('/api/packages', { code: 'PK01', name: 'Starter', price: 3000, components: [{ code: 'ZZ9', quantity: 1 }] });
    expect(bad.statusCode).toBe(400);
    const res = await owner.post('/api/packages', { code: 'PK01', name: 'Starter', price: 3000, validityDays: 365, components: [{ code: 'BP01', quantity: 1 }, { code: 'sv01', quantity: 2 }] });
    expect(res.statusCode).toBe(201);
    const pk = (await owner.get(`/api/packages/${res.json().id}`)).json();
    expect(pk.componentsText).toBe('BP01:1; SV01:2');
    const bp01 = (await owner.get('/api/products?search=BP01')).json().items[0];
    const del = await owner.del(`/api/products/${bp01.id}`);
    expect(del.statusCode).toBe(409);
    expect(del.json().error.message).toContain('PK01');
  });
});

describe('bulk delete', () => {
  it('deletes the selected products and reports the ones it could not', async () => {
    const a = (await owner.post('/api/products', { code: 'DEL1', name: 'Delete me 1', price: 1 })).json().id;
    const b = (await owner.post('/api/products', { code: 'DEL2', name: 'Delete me 2', price: 1 })).json().id;
    const bp01 = (await owner.get('/api/products?search=BP01')).json().items[0].id; // used by PK01
    const res = await owner.post('/api/products/bulk-delete', { ids: [a, b, bp01] });
    expect(res.statusCode).toBe(200);
    const r = res.json();
    expect(r.succeeded).toBe(2);
    expect(r.failed).toBe(1);
    expect(r.results[2].error).toContain('PK01');
    expect((await owner.get(`/api/products/${a}`)).statusCode).toBe(404);
  });

  it('applies the single-delete rules to users: never the owner or yourself', async () => {
    const ids = [seed.acme.users.cashier, seed.acme.users.owner];
    const r = (await owner.post('/api/users/bulk-delete', { ids })).json();
    expect(r.succeeded).toBe(1);
    expect(r.results[1].ok).toBe(false);
  });

  it('cannot delete another company’s records', async () => {
    const globex = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    const r = (await globex.post('/api/users/bulk-delete', { ids: [seed.acme.users.manager] })).json();
    expect(r.succeeded).toBe(0);
  });
});

describe('Excel import', () => {
  const rows = [
    { code: 'IMP1', name: 'Imported one', category: 'hardware', price: 10, status: 'Active' },
    { code: 'IMP2', name: 'Imported two', price: 'abc' },
    { code: 'IMP1', name: 'Duplicate in file', price: 5 },
    { code: 'IMP3', name: 'Imported three', price: '12.5', taxRate: 5 },
    { code: 'IMP4', name: 'Unknown category', category: 'Cars', price: 1 },
  ];

  it('dry run checks every row and saves nothing', async () => {
    const r = (await owner.post('/api/products/import', { rows, dryRun: true })).json();
    expect(r.dryRun).toBe(true);
    expect(r.results.map((x: any) => x.ok)).toEqual([true, false, false, true, false]);
    expect(r.results[4].error).toContain('Cars');
    expect(r.results[1].error).toMatch(/price/);
    expect((await owner.get('/api/products?search=IMP')).json().total).toBe(0);
  });

  it('imports the good rows and skips the bad ones', async () => {
    const r = (await owner.post('/api/products/import', { rows })).json();
    expect(r.created).toBe(2);
    expect(r.failed).toBe(3);
    expect((await owner.get('/api/products?search=IMP1')).json().items[0].category).toBe('Hardware');
    expect((await owner.get('/api/products?search=IMP')).json().total).toBe(2);
  });

  it('updates existing codes when asked', async () => {
    const r = (await owner.post('/api/products/import', { rows: [{ code: 'imp1', name: 'Imported one v2', price: 11 }], updateExisting: true })).json();
    expect(r.updated).toBe(1);
    expect((await owner.get('/api/products?search=IMP1')).json().items[0].name).toBe('Imported one v2');
  });

  it('imports packages with components written as text', async () => {
    const r = (await owner.post('/api/packages/import', { rows: [{ code: 'PK02', name: 'Bundle', price: 100, components: 'IMP1:2; SV01' }] })).json();
    expect(r.created).toBe(1);
    const pk = (await owner.get('/api/packages?search=PK02')).json().items[0];
    expect(pk.componentsText).toBe('IMP1:2; SV01:1');
  });

  it('imports users with role names and branch codes', async () => {
    const r = (await owner.post('/api/users/import', {
      rows: [
        { fullName: 'Noor Hassan', username: 'acme.noor', email: 'noor@acme.test', password: 'Welcome@123', roles: 'Cashier', branches: 'DT, MALL' },
        { fullName: 'Bad Role', username: 'acme.badrole', email: 'bad@acme.test', password: 'Welcome@123', roles: 'Pilot', branches: 'DT' },
        { fullName: 'Dup', username: 'acme.noor', email: 'dup@acme.test', password: 'Welcome@123', branches: 'DT' },
      ],
    })).json();
    expect(r.results.map((x: any) => x.ok)).toEqual([true, false, false]);
    expect(r.results[1].error).toContain('Pilot');
    const u = (await owner.get('/api/users?search=acme.noor')).json().items[0];
    expect(u.roles.map((x: any) => x.name)).toEqual(['Cashier']);
    expect(u.branches.map((b: any) => b.name).sort()).toEqual(['Downtown Store', 'Mall Outlet']);
  });

  it('a branch manager cannot import users into branches they do not manage', async () => {
    const bm = api(app, await login(app, 'ACME', 'acme.bm.downtown'));
    const r = (await bm.post('/api/users/import', { rows: [{ fullName: 'Mall Person', username: 'acme.mallp', email: 'mallp@acme.test', password: 'Welcome@123', branches: 'MALL' }] })).json();
    expect(r.succeeded).toBe(0);
  });
});

describe('payment types', () => {
  it('every company starts with Cash, Card and Fawran', async () => {
    const list = (await owner.get('/api/payment-types')).json().items;
    expect(list.map((p: any) => p.code)).toEqual(['CASH', 'CARD', 'FAWRAN']);
    expect(list[2].method).toBe('bank_transfer');
    expect(list[2].requiresReference).toBe(true);
  });

  it('adds, edits, rejects duplicates and bulk deletes', async () => {
    const r = await owner.post('/api/payment-types', { name: 'Apple Pay', code: 'APPLEPAY', method: 'wallet', sortOrder: 4 });
    expect(r.statusCode).toBe(201);
    expect((await owner.post('/api/payment-types', { name: 'cash', code: 'CASH2' })).statusCode).toBe(409);
    expect((await owner.put(`/api/payment-types/${r.json().id}`, { name: 'Apple Pay', code: 'APPLEPAY', method: 'wallet', requiresReference: true })).json().requiresReference).toBe(true);
    const del = (await owner.post('/api/payment-types/bulk-delete', { ids: [r.json().id] })).json();
    expect(del.succeeded).toBe(1);
  });

  it('imports from Excel rows with friendly values', async () => {
    const r = (await owner.post('/api/payment-types/import', { rows: [
      { name: 'Cheque', code: 'CHQ', method: 'Cheque', requiresReference: 'Yes' },
      { name: 'Bad', code: 'BAD', method: 'Bitcoin' },
    ] })).json();
    expect(r.results.map((x: any) => x.ok)).toEqual([true, false]);
  });

  it('is separate per company and needs permission', async () => {
    const globex = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    expect((await globex.get('/api/payment-types')).json().total).toBe(3);
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier.mall'));
    expect((await cashier.get('/api/payment-types')).statusCode).toBe(200);
    expect((await cashier.post('/api/payment-types', { name: 'X', code: 'XX' })).statusCode).toBe(403);
  });
});
