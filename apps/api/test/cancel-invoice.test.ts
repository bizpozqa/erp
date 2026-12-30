/** Canceling an invoice: who may do it, and that it leaves every report, the Cash Book, stock and stamp cards. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/core/db';
import { api, freshDb, login, makeApp, type Seed } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let seed: Seed;
let owner: ReturnType<typeof api>;
let cashier: ReturnType<typeof api>;
let cash = '', cust = '', product = '', service = '', pack = '';

const get = async (url: string, as = owner) => (await as.get(url)).json();
const cancel = (id: string, reason?: string, as = owner) => as.post(`/api/pos/sales/${id}/cancel`, reason ? { reason } : {});
const card = async () => (await get(`/api/pos/customers/${cust}/loyalty`)).card;
const stock = async () => Number((await get(`/api/products/${product}`)).stock);
/** One bill of 1 product + 1 service + 1 package (holding 2 products) = 200, plus a 20 tip. */
const sell = async (extra: Record<string, unknown> = {}, amount = 220, as = cashier) => {
  const staffUserId = seed.acme.users.cashier;
  const r = await as.post('/api/pos/sales', {
    items: [{ itemId: product, quantity: 1 }, { itemId: service, quantity: 1, staffUserId }, { itemId: pack, quantity: 1, staffUserId }],
    tip: { amount: 20, staffUserId }, payments: [{ paymentTypeId: cash, amount }], ...extra,
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
};
/** A customer bill of one product (50). */
const stampBill = (extra: Record<string, unknown> = {}, amount = 50) =>
  sell({ customerId: cust, items: [{ itemId: product, quantity: 1 }], tip: null, payments: amount ? [{ paymentTypeId: cash, amount }] : [], ...extra });

beforeAll(async () => {
  seed = await freshDb();
  app = await makeApp();
  owner = api(app, await login(app, 'ACME', 'acme.owner'));
  await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.DT });
  product = (await owner.post('/api/products', { code: 'P1', name: 'Shampoo', price: 50, stock: 100 })).json().id;
  service = (await owner.post('/api/services', { code: 'S1', name: 'Haircut', price: 50, commissionType: 'percent', commissionValue: 40 })).json().id;
  pack = (await owner.post('/api/packages', { code: 'K1', name: 'Combo', price: 100, components: [{ code: 'P1', quantity: 2 }] })).json().id;
  cash = (await get('/api/payment-types')).items.find((p: any) => p.code === 'CASH').id;
  cust = (await owner.post('/api/pos/customers', { name: 'Sara Ahmed', mobile: '55551234' })).json().id;
  cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
  await cashier.post('/api/pos/shift/open');
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('Cancel invoice', () => {
  it('takes the bill out of sales, commission, tips, shift and Cash Book, and puts stock back', async () => {
    await sell();
    const views = () => Promise.all([
      get('/api/pos/reports/sales'), get('/api/pos/reports/commission'), get('/api/pos/reports/analysis'), get('/api/pos/reports/shifts'),
      get('/api/pos/cashbook'), get('/api/pos/shift/bills', cashier),
    ]);
    const before = await views();
    const stockBefore = await stock();
    const sale = await sell();
    expect(await stock()).toBe(stockBefore - 3);
    expect((await get('/api/pos/reports/sales')).totals).toMatchObject({ bills: 2, net: 400, tips: 40 });

    const res = await cancel(sale.id, 'Wrong service');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'canceled', cancelReason: 'Wrong service', canceledByName: 'Alice Owner', total: '220.00' });
    expect(await views()).toEqual(before);
    expect(await stock()).toBe(stockBefore);
    expect((await get('/api/pos/shift/report', cashier))).toMatchObject({ bills: 1, sales: 220, tips: 20 });
  });

  it('cannot be done twice, not even at the same moment', async () => {
    const sale = await sell();
    const before = await stock();
    const both = await Promise.all([cancel(sale.id), cancel(sale.id)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await stock()).toBe(before + 3);
  });

  it('is for administrators only, inside their own company', async () => {
    const sale = await sell();
    for (const u of ['acme.cashier', 'acme.manager', 'acme.bm.downtown']) {
      expect((await cancel(sale.id, undefined, api(app, await login(app, 'ACME', u)))).statusCode).toBe(403);
    }
    expect((await cancel(sale.id, undefined, api(app, await login(app, 'GLOBEX', 'globex.owner')))).statusCode).toBe(404);
    expect((await get(`/api/pos/sales/${sale.id}`)).status).toBe('completed');

    // A user with the Administrator role may, but only for the branches they work in.
    const mall = await owner.put(`/api/users/${seed.acme.users.bmMallAir}`, { roleIds: [seed.acme.roleIds.Administrator] });
    expect(mall.statusCode, mall.body).toBe(200);
    expect((await cancel(sale.id, undefined, api(app, await login(app, 'ACME', 'acme.bm.mall')))).statusCode).toBe(404);
    await owner.put(`/api/users/${seed.acme.users.bmDowntown}`, { roleIds: [seed.acme.roleIds.Administrator] });
    expect((await cancel(sale.id, undefined, api(app, await login(app, 'ACME', 'acme.bm.downtown')))).statusCode).toBe(200);
  });

  it('lists canceled invoices by the day of cancellation and by branch', async () => {
    const r = await get('/api/pos/reports/canceled');
    expect(r.totals).toEqual({ invoices: 3, value: 660 });
    expect(r.invoices[2]).toMatchObject({ reason: 'Wrong service', canceledBy: 'Alice Owner', cashierName: 'Casey Cashier', paidBy: 'Cash', total: 220 });
    expect(r.invoices[2].invoiceNo).toMatch(/^INV-\d{6}$/);
    expect((await get(`/api/pos/reports/canceled?branchId=${seed.acme.branches.MALL}`)).invoices).toEqual([]);
    expect((await get('/api/pos/reports/canceled?from=2020-01-01&to=2020-01-31')).totals.invoices).toBe(0);
    expect((await cashier.get('/api/pos/reports/canceled')).statusCode).toBe(403);
  });

  it('takes the stamp back, and gives a used reward back', async () => {
    await owner.put('/api/modules/loyalty', { enabled: true });
    const earned = [];
    for (let i = 0; i < 5; i++) earned.push(await stampBill());
    await cancel(earned[0].id);
    expect((await card()).stamps).toBe(4);

    const half = await stampBill({ loyaltyReward: 4 }, 25);
    expect((await card()).rewards[0].state).toBe('used');
    await cancel(half.id);
    expect(await card()).toMatchObject({ stamps: 4, rewards: [{ state: 'ready' }, { state: 'locked' }] });

    // Use both rewards, then cancel the free bill: the old card comes back with its first reward still used.
    await stampBill({ loyaltyReward: 4 }, 25);
    for (let i = 0; i < 4; i++) await stampBill();
    const free = await stampBill({ loyaltyReward: 8 }, 0);
    expect((await card()).stamps).toBe(0);
    await cancel(free.id);
    expect(await card()).toMatchObject({ stamps: 8, rewards: [{ state: 'used' }, { state: 'ready' }] });
    const h = (await get(`/api/loyalty/customers/${cust}`)).history[0];
    expect(h).toMatchObject({ type: 'adjust', change: 8, stampsAfter: 8, reason: `${free.invoiceNo} canceled` });
  });
});
