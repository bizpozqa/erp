/** POS Billing: server-side totals, staff for services, discounts, payment types, branches. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/core/db';
import { api, freshDb, login, makeApp, type Seed } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let seed: Seed;
let owner: ReturnType<typeof api>;
let ids: Record<string, string> = {};
let pay: Record<string, string> = {};

beforeAll(async () => {
  seed = await freshDb();
  app = await makeApp();
  owner = api(app, await login(app, 'ACME', 'acme.owner'));
  await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.DT });
  for (const [path, body] of [
    ['/api/products', { code: 'BP01', name: 'POS terminal', price: 2450 }],
    ['/api/products', { code: 'BP02', name: 'Printer', price: 650 }],
    ['/api/services', { code: 'SV01', name: 'Installation', price: 250 }],
    ['/api/packages', { code: 'PK01', name: 'Starter', price: 3000, components: [{ code: 'BP01', quantity: 1 }] }],
  ] as const) ids[body.code] = (await owner.post(path, body)).json().id;
  for (const p of (await owner.get('/api/payment-types')).json().items) pay[p.code] = p.id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('POS catalog', () => {
  it('lists items, payment types and branch staff', async () => {
    const c = (await owner.get('/api/pos/catalog')).json();
    expect(c.items.map((i: any) => i.code).sort()).toEqual(['BP01', 'BP02', 'PK01', 'SV01']);
    expect(c.paymentTypes.map((p: any) => p.code)).toEqual(['CASH', 'CARD', 'FAWRAN']);
    const names = c.staff.map((s: any) => s.fullName);
    expect(names).toContain('Dana Downtown'); // assigned to DT
    expect(names).not.toContain('Mia Cashier'); // Mall only
  });
});

describe('POS sale', () => {
  it('works out totals on the server and numbers invoices', async () => {
    const r = await owner.post('/api/pos/sales', {
      items: [
        { itemId: ids.BP02, quantity: 2 },
        { itemId: ids.SV01, quantity: 1, staffUserId: seed.acme.users.bmDowntown },
      ],
      discount: { type: 'percent', value: 10 },
      paymentTypeId: pay.CASH,
      amountReceived: 1500,
    });
    expect(r.statusCode).toBe(201);
    const s = r.json();
    expect(s.invoiceNo).toBe('INV-000001');
    expect(s.subtotal).toBe('1550.00');
    expect(s.discountAmount).toBe('155.00');
    expect(s.total).toBe('1395.00');
    expect(s.changeDue).toBe('105.00');
    expect(s.items[1].staffName).toBe('Dana Downtown');
    expect((await owner.post('/api/pos/sales', { items: [{ itemId: ids.PK01, quantity: 1 }], paymentTypeId: pay.CASH })).statusCode).toBe(400);
    const r2 = await owner.post('/api/pos/sales', { items: [{ itemId: ids.PK01, quantity: 1, staffUserId: seed.acme.users.bmDowntown }], discount: { type: 'amount', value: 100 }, paymentTypeId: pay.FAWRAN, reference: 'FW123' });
    expect(r2.json().invoiceNo).toBe('INV-000002');
    expect(r2.json().total).toBe('2900.00');
  });

  it('refuses bad sales', async () => {
    const base = { paymentTypeId: pay.CASH };
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.SV01, quantity: 1 }] })).json().error.message).toContain('Choose the staff');
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.SV01, quantity: 1, staffUserId: seed.acme.users.cashierMall }] })).statusCode).toBe(400);
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.BP01, quantity: 1 }], discount: { type: 'percent', value: 120 } })).statusCode).toBe(400);
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.BP01, quantity: 1 }], discount: { type: 'amount', value: 5000 } })).statusCode).toBe(400);
    expect((await owner.post('/api/pos/sales', { paymentTypeId: pay.FAWRAN, items: [{ itemId: ids.BP01, quantity: 1 }] })).json().error.message).toContain('reference');
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.BP01, quantity: 1 }], amountReceived: 10 })).statusCode).toBe(400);
  });

  it('a cashier can sell but not give discounts or see other people’s sales', async () => {
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    const ok = await cashier.post('/api/pos/sales', { items: [{ itemId: ids.BP02, quantity: 1 }], paymentTypeId: pay.CARD });
    expect(ok.statusCode).toBe(201);
    expect((await cashier.get(`/api/pos/sales/${ok.json().id}`)).statusCode).toBe(200);
    expect((await cashier.post('/api/pos/sales', { items: [{ itemId: ids.BP02, quantity: 1 }], paymentTypeId: pay.CARD, discount: { type: 'amount', value: 5 } })).statusCode).toBe(403);
    expect((await cashier.get('/api/pos/sales')).statusCode).toBe(403);
  });

  it('other companies cannot see the sales', async () => {
    const globex = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    const list = (await owner.get('/api/pos/sales')).json();
    expect((await globex.get(`/api/pos/sales/${list.items[0].id}`)).statusCode).toBe(404);
    expect((await globex.get('/api/pos/sales')).json().total).toBe(0);
  });
});
