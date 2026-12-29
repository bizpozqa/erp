/** Loyalty Stamps: opt-in, a stamp per customer bill, rewards at the till, settings, corrections and isolation. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/core/db';
import { api, freshDb, login, makeApp, type Seed } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let seed: Seed;
let owner: ReturnType<typeof api>;
let item = '';
let cash = '';
let cust = '';

const sell = (extra: Record<string, unknown> = {}, amount = 100, as = owner) =>
  as.post('/api/pos/sales', { customerId: cust, items: [{ itemId: item, quantity: 1 }], payments: amount ? [{ paymentTypeId: cash, amount }] : [], ...extra });
const card = async () => (await owner.get(`/api/pos/customers/${cust}/loyalty`)).json().card;
const detail = async () => (await owner.get(`/api/loyalty/customers/${cust}`)).json();

beforeAll(async () => {
  seed = await freshDb();
  app = await makeApp();
  owner = api(app, await login(app, 'ACME', 'acme.owner'));
  await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.DT });
  item = (await owner.post('/api/products', { code: 'P1', name: 'Shampoo', price: 100 })).json().id;
  cash = (await owner.get('/api/payment-types')).json().items.find((p: any) => p.code === 'CASH').id;
  cust = (await owner.post('/api/pos/customers', { name: 'Sara Ahmed', mobile: '55551234' })).json().id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('Loyalty Stamps', () => {
  it('starts off: no stamps, no page, until the store admin switches it on', async () => {
    expect(await card()).toBe(null);
    expect((await sell()).json().loyalty).toBe(null);
    expect((await owner.get('/api/loyalty/settings')).statusCode).toBe(403);
    expect((await owner.put('/api/modules/loyalty', { enabled: true })).statusCode).toBe(200);
    expect((await owner.get('/api/loyalty/settings')).json().rewards).toEqual([{ stamps: 4, percent: 50 }, { stamps: 8, percent: 100 }]);
  });

  it('lists every till customer and gives one stamp per bill with a customer', async () => {
    expect((await owner.get('/api/loyalty/customers')).json().items).toMatchObject([{ name: 'Sara Ahmed', card: { stamps: 0, size: 8 } }]);
    expect((await sell({ loyaltyReward: 4 }, 50)).json().error.message).toContain('needs 4');
    for (let i = 1; i <= 4; i++) expect((await sell()).json().loyalty).toEqual({ type: 'earn', stampsAfter: i });
    expect((await sell({ customerId: null })).json().loyalty).toBe(null);
    expect((await card()).rewards).toEqual([{ stamps: 4, percent: 50, state: 'ready' }, { stamps: 8, percent: 100, state: 'locked' }]);
  });

  it('gives 50% once at 4 stamps, without stacking on another discount', async () => {
    expect((await sell({ loyaltyReward: 4, discount: { type: 'percent', value: 10 } }, 100)).statusCode).toBe(400);
    expect((await sell({ loyaltyReward: 4, customerId: null }, 100)).statusCode).toBe(400);
    const r = (await sell({ loyaltyReward: 4 }, 50)).json();
    expect(r).toMatchObject({ discountAmount: '50.00', total: '50.00', changeDue: '0.00', loyalty: { type: 'reward', stampsAfter: 4 } });
    expect((await sell({ loyaltyReward: 4 }, 50)).json().error.message).toContain('already used');
    expect(await card()).toMatchObject({ stamps: 4, rewards: [{ state: 'used' }, { state: 'locked' }] });
  });

  it('gives 100% at 8 with nothing to pay, then starts a new card and carries extra stamps over', async () => {
    for (let i = 0; i < 5; i++) await sell();
    expect((await sell({}, 0)).json().error.message).toContain('Add at least one payment');
    const [a, b] = await Promise.all([sell({ loyaltyReward: 8 }, 0), sell({ loyaltyReward: 8 }, 0)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 400]); // two tills cannot use one reward twice
    const won = a.statusCode === 201 ? a : b;
    expect(won.json()).toMatchObject({ total: '0.00', payments: [], paymentTypeName: 'No payment', loyalty: { type: 'reward', stampsAfter: 1 } });
    expect(await card()).toMatchObject({ stamps: 1, rewards: [{ state: 'locked' }, { state: 'locked' }] });
    expect((await owner.get('/api/pos/shift/bills')).json().bills[0].payments).toEqual(['No payment']);
    const from = won.json().businessDate;
    expect((await owner.get(`/api/pos/reports/sales?from=${from}&to=${from}`)).statusCode).toBe(200);
  });

  it('saves new rewards and refuses bad ones', async () => {
    expect((await owner.put('/api/loyalty/settings', { rewards: [] })).statusCode).toBe(400);
    expect((await owner.put('/api/loyalty/settings', { rewards: [{ stamps: 4, percent: 120 }] })).statusCode).toBe(400);
    expect((await owner.put('/api/loyalty/settings', { rewards: [{ stamps: 4, percent: 50 }, { stamps: 4, percent: 60 }] })).statusCode).toBe(400);
    expect((await owner.put('/api/loyalty/settings', { rewards: [{ stamps: 6, percent: 75 }, { stamps: 2, percent: 20 }] })).json().rewards).toEqual([{ stamps: 2, percent: 20 }, { stamps: 6, percent: 75 }]);
    await sell();
    expect((await sell({ loyaltyReward: 2 }, 80)).json().total).toBe('80.00');
  });

  it('corrects stamps by hand and keeps the history', async () => {
    const url = `/api/loyalty/customers/${cust}/adjust`;
    expect((await owner.post(url, { change: -50, reason: 'Mistake' })).statusCode).toBe(400);
    expect((await owner.post(url, { change: 3 })).statusCode).toBe(400);
    expect((await owner.post(url, { change: 3, reason: 'Paper card' })).json().card.stamps).toBe(5);
    expect((await detail()).history[0]).toMatchObject({ type: 'adjust', change: 3, stampsAfter: 5, reason: 'Paper card', by: 'Alice Owner' });
  });

  it('lets a cashier use stamps at the till but not the page, and hides customers from other companies', async () => {
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    await cashier.post('/api/pos/shift/open');
    expect((await cashier.get(`/api/pos/customers/${cust}/loyalty`)).json().card.stamps).toBe(5);
    expect((await sell({}, 100, cashier)).json().loyalty.stampsAfter).toBe(6);
    expect((await sell({ loyaltyReward: 6 }, 25, cashier)).json().loyalty).toEqual({ type: 'reward', stampsAfter: 0 });
    expect((await cashier.get('/api/loyalty/customers')).statusCode).toBe(403);
    expect((await cashier.put('/api/loyalty/settings', { rewards: [{ stamps: 1, percent: 100 }] })).statusCode).toBe(403);
    const globex = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    await globex.put('/api/modules/loyalty', { enabled: true });
    expect((await globex.get(`/api/loyalty/customers/${cust}`)).statusCode).toBe(404);
    expect((await globex.get('/api/loyalty/customers')).json().total).toBe(0);
  });

  it('gives no stamps at a branch where the app is switched off', async () => {
    await owner.put('/api/modules/loyalty', { enabled: true, branchIds: [seed.acme.branches.MALL] });
    expect(await card()).toBe(null);
    expect((await sell()).json().loyalty).toBe(null);
    expect((await sell({ loyaltyReward: 4 }, 100)).statusCode).toBe(400);
  });
});
