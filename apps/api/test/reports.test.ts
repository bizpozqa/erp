/** Reports menu: sales by business day, staff wise sales and sales analysis, limited to the user's branches. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/core/db';
import { api, freshDb, login, makeApp, type Seed } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let seed: Seed;
let owner: ReturnType<typeof api>;
const ids: Record<string, string> = {};
const pay: Record<string, string> = {};

beforeAll(async () => {
  seed = await freshDb();
  app = await makeApp();
  owner = api(app, await login(app, 'ACME', 'acme.owner'));
  for (const [path, body] of [
    ['/api/products', { code: 'BP01', name: 'POS terminal', price: 2450 }],
    ['/api/products', { code: 'BP02', name: 'Printer', price: 650 }],
    ['/api/services', { code: 'SV01', name: 'Installation', price: 250, commissionType: 'percent', commissionValue: 10 }],
    ['/api/services', { code: 'SV02', name: 'Training', price: 100, commissionType: 'Value', commissionValue: 15 }],
    ['/api/packages', { code: 'PK01', name: 'Starter', price: 3000, components: [{ code: 'BP01', quantity: 1 }] }],
  ] as const) ids[body.code] = (await owner.post(path, body)).json().id;
  for (const p of (await owner.get('/api/payment-types')).json().items) pay[p.code] = p.id;

  // Downtown: owner sells 2 printers + installation, 50 off, 20 tip, card 1000 + cash 600 (80 change).
  await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.DT });
  const a = await owner.post('/api/pos/sales', {
    items: [{ itemId: ids.BP02, quantity: 2 }, { itemId: ids.SV01, quantity: 1, staffUserId: seed.acme.users.bmDowntown }],
    discount: { type: 'amount', value: 50 },
    tip: { amount: 20, staffUserId: seed.acme.users.bmDowntown },
    payments: [{ paymentTypeId: pay.CARD, amount: 1000 }, { paymentTypeId: pay.CASH, amount: 600 }],
  });
  expect(a.statusCode, a.body).toBe(201);

  // Mall: the mall cashier sells a package by Fawran.
  const mia = api(app, await login(app, 'ACME', 'acme.cashier.mall'));
  await mia.post('/api/pos/shift/open');
  const b = await mia.post('/api/pos/sales', {
    items: [{ itemId: ids.PK01, quantity: 1, staffUserId: seed.acme.users.cashierMall }],
    payments: [{ paymentTypeId: pay.FAWRAN, amount: 3000, reference: 'FW-1' }],
  });
  expect(b.statusCode, b.body).toBe(201);
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('Sales report', () => {
  it('totals every branch for today by default', async () => {
    const r = (await owner.get('/api/pos/reports/sales')).json();
    expect(r.from).toBe(r.today);
    expect(r.totals).toMatchObject({ bills: 2, gross: 4550, discount: 50, net: 4500, tips: 20, collected: 4520, averageBill: 2250 });
    expect(r.totals.payments).toEqual({ [pay.CARD]: 1000, [pay.CASH]: 520, [pay.FAWRAN]: 3000 });
    expect(r.paymentTypes.map((p: any) => p.name)).toEqual(['Cash', 'Card', 'Fawran']);
    expect(r.days).toHaveLength(1);
    expect(r.days[0]).toMatchObject({ date: r.today, bills: 2, net: 4500, services: 1, packages: 1 });
    expect(r.bills.map((b: any) => b.paidBy)).toEqual(['Fawran', 'Card + Cash']);
  });

  it('filters by branch and by date', async () => {
    const dt = (await owner.get(`/api/pos/reports/sales?branchId=${seed.acme.branches.DT}`)).json();
    expect(dt.totals.bills).toBe(1);
    expect(dt.totals.net).toBe(1500);
    const past = (await owner.get('/api/pos/reports/sales?from=2020-01-01&to=2020-01-31')).json();
    expect(past.totals.bills).toBe(0);
    expect((await owner.get('/api/pos/reports/sales?from=2026-02-01&to=2026-01-01')).statusCode).toBe(400);
  });
});

describe('Staff wise sales', () => {
  it('credits services, packages and tips to the staff on each line', async () => {
    const r = (await owner.get('/api/pos/reports/sales')).json();
    const dana = r.staff.find((s: any) => s.name === 'Dana Downtown');
    expect(dana).toMatchObject({ services: 1, packages: 0, bills: 1, amount: 250, tips: 20 });
    const mia = r.staff.find((s: any) => s.name === 'Mia Cashier');
    expect(mia).toMatchObject({ packages: 1, amount: 3000, tips: 0 });
    expect(r.cashiers.map((c: any) => [c.name, c.bills, c.net, c.days])).toEqual([['Mia Cashier', 1, 3000, 1], ['Alice Owner', 1, 1500, 1]]);
  });
});

describe('Sales analysis', () => {
  it('breaks sales down by type, item and hour', async () => {
    const r = (await owner.get('/api/pos/reports/sales')).json();
    expect(Object.fromEntries(r.byType.map((t: any) => [t.kind, t.amount]))).toEqual({ service: 250, product: 1300, package: 3000 });
    expect(r.topItems[0]).toMatchObject({ name: 'Starter', kind: 'package', quantity: 1, amount: 3000 });
    expect(r.topItems[1]).toMatchObject({ name: 'Printer', quantity: 2, amount: 1300 });
    expect(r.byHour.reduce((n: number, h: any) => n + h.bills, 0)).toBe(2);
    expect(r.byCategory.length).toBeGreaterThan(0);
  });
});

describe('Phone sales analysis', () => {
  it('totals sales after discount, by day, hour and staff', async () => {
    const r = (await owner.get('/api/pos/reports/analysis')).json();
    expect(r.totals).toMatchObject({ sales: 4500, bills: 2, averageBill: 2250 });
    expect(r.byHour).toHaveLength(24);
    expect(r.byHour.reduce((n: number, h: any) => n + h.amount, 0)).toBe(4500);
    expect(r.byDay).toEqual([{ date: r.today, amount: 4500 }]);
    expect(r.topItems[0]).toMatchObject({ name: 'Starter', amount: 3000 });
    expect(r.staffOptions.map((s: any) => s.name)).toEqual(expect.arrayContaining(['Dana Downtown', 'Mia Cashier']));
    const dana = (await owner.get(`/api/pos/reports/analysis?staffId=${seed.acme.users.bmDowntown}`)).json();
    expect(dana.totals.bills).toBe(1);
    expect(dana.totals.sales).toBeGreaterThan(0);
    expect(dana.totals.sales).toBeLessThan(250); // installation after its share of the 50 discount
    const week = (await owner.get(`/api/pos/reports/analysis?from=2026-01-01&to=2026-01-07`)).json();
    expect(week.byDay).toHaveLength(7);
    expect(week.totals.sales).toBe(0);
  });
});

describe('Access', () => {
  it('limits branch managers to their branches and hides reports from cashiers', async () => {
    const max = api(app, await login(app, 'ACME', 'acme.bm.mall'));
    const r = (await max.get('/api/pos/reports/sales')).json();
    expect(r.totals.bills).toBe(1);
    expect(r.totals.net).toBe(3000);
    expect((await max.get(`/api/pos/reports/sales?branchId=${seed.acme.branches.DT}`)).statusCode).toBe(400);

    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    expect((await cashier.get('/api/pos/reports/sales')).statusCode).toBe(403);
  });

  it('shows the Reports menu to those who may see it', async () => {
    const menu = (s: any) => s.me.navigation.find((n: any) => n.key === 'reports');
    const o = menu(await login(app, 'ACME', 'acme.owner'));
    expect(o.children.map((c: any) => c.label)).toEqual(['Sales Report', 'Staff wise Sales Report', 'Sales Analysis', 'Staff Commission Report', 'Shift Report', 'Daily Report', 'Business Day', 'Canceled Invoices']);
    expect(menu(await login(app, 'ACME', 'acme.cashier'))).toBeUndefined();
  });
});

describe('Staff commission', () => {
  it('rejects a percentage over 100 and keeps the commission on the service', async () => {
    const bad = await owner.post('/api/services', { code: 'SV09', name: 'Bad', price: 10, commissionType: 'percent', commissionValue: 120 });
    expect(bad.statusCode).toBe(400);
    const sv = (await owner.get(`/api/services/${ids.SV01}`)).json();
    expect(sv).toMatchObject({ commissionType: 'percent', commissionValue: '10.00' });
  });

  it('works out commission after the bill discount, for the chosen staff', async () => {
    // 2 x Training (fixed 15 each) for Max + Installation (10%) for Dana, 10% off the bill, tip 30 to Dana.
    await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.DT });
    const s = await owner.post('/api/pos/sales', {
      items: [
        { itemId: ids.SV01, quantity: 1, staffUserId: seed.acme.users.bmDowntown },
        { itemId: ids.SV02, quantity: 2, staffUserId: seed.acme.users.manager },
      ],
      discount: { type: 'percent', value: 10 },
      tip: { amount: 30, staffUserId: seed.acme.users.bmDowntown },
      payments: [{ paymentTypeId: pay.CARD, amount: 435 }],
    });
    expect(s.statusCode, s.body).toBe(201);
    const lines = s.json().items;
    expect(lines.map((l: any) => [l.name, l.discountAmount, l.netAmount, l.commissionAmount])).toEqual([
      ['Installation', '25.00', '225.00', '22.50'],
      ['Training', '20.00', '180.00', '30.00'],
    ]);

    const r = (await owner.get('/api/pos/reports/commission')).json();
    // The first Installation (before commission was set in this test file it was already 10%) also counts.
    const dana = r.staff.find((x: any) => x.name === 'Dana Downtown');
    expect(dana.tips).toBe(50); // 20 earlier + 30 now
    const row = r.rows.find((x: any) => x.service === 'Training');
    expect(row).toMatchObject({ staffName: 'Mark Manager', quantity: 2, value: 200, discount: 20, net: 180, commissionType: 'amount', commissionRate: 15, commission: 30, paidBy: 'Card' });
    expect(r.staffOptions.map((x: any) => x.name)).toEqual(['Dana Downtown', 'Mark Manager']);

    const only = (await owner.get(`/api/pos/reports/commission?staffId=${seed.acme.users.manager}`)).json();
    expect(only.rows).toHaveLength(1);
    expect(only.totals).toMatchObject({ services: 2, net: 180, commission: 30, tips: 0 });

    // Report viewers can open the invoice.
    const inv = await owner.get(`/api/pos/sales/${row.saleId}`);
    expect(inv.statusCode).toBe(200);
  });
});

describe('Shift report', () => {
  it('shows open shifts as they run and closed shifts with their totals', async () => {
    const open = (await owner.get('/api/pos/reports/shifts')).json();
    const mia = open.shifts.find((x: any) => x.cashierName === 'Mia Cashier');
    expect(mia).toMatchObject({ status: 'open', bills: 1, invoiceValue: 3000, commission: 0, branchName: 'Mall Outlet' });
    expect(mia.opened).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} (AM|PM)$/);
    // Phone dashboard: open shifts by business day
    expect((await owner.get(`/api/pos/reports/shifts?status=open&from=${mia.businessDate}&to=${mia.businessDate}`)).json().shifts.some((x: any) => x.id === mia.id)).toBe(true);
    expect((await owner.get('/api/pos/reports/shifts?status=open&from=2020-01-01&to=2020-01-02')).json().shifts).toHaveLength(0);
    expect((await owner.get('/api/pos/reports/shifts?status=closed')).json().shifts).toHaveLength(0);

    // The owner closes it from the shift card; a cashier may not, and it closes only once.
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier.mall'));
    expect((await cashier.post(`/api/pos/shifts/${mia.id}/close`)).statusCode).toBe(403);
    const other = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    expect((await other.post(`/api/pos/shifts/${mia.id}/close`)).statusCode).toBe(404);
    const done = await owner.post(`/api/pos/shifts/${mia.id}/close`);
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json()).toMatchObject({ cashier: 'Mia Cashier', bills: 1, sales: 3000 });
    expect((await owner.post(`/api/pos/shifts/${mia.id}/close`)).statusCode).toBe(409);
    expect((await cashier.get('/api/pos/shift')).json()).toMatchObject({ shift: null, required: true });
    const closed = (await owner.get('/api/pos/reports/shifts?status=closed')).json();
    expect(closed.shifts).toHaveLength(1);
    expect(closed.shifts[0]).toMatchObject({ cashierName: 'Mia Cashier', status: 'closed', invoiceValue: 3000 });
    expect(closed.shifts[0].closed).toBeTruthy();
    expect(closed.cashiers.map((c: any) => c.name)).toContain('Mia Cashier');
    // filters
    expect((await owner.get(`/api/pos/reports/shifts?status=closed&branchId=${seed.acme.branches.DT}`)).json().shifts).toHaveLength(0);
    expect((await owner.get(`/api/pos/reports/shifts?status=closed&userId=${seed.acme.users.cashier}`)).json().shifts).toHaveLength(0);
    expect((await owner.get('/api/pos/reports/shifts?status=closed&from=2020-01-01&to=2020-01-02')).json().shifts).toHaveLength(0);
    expect((await owner.get('/api/pos/reports/shifts')).json().shifts.some((x: any) => x.cashierName === 'Mia Cashier')).toBe(false);
  });
});

describe('Business Day report', () => {
  it('takes staff commission and Cash Book expenses off the sales, without tips', async () => {
    const DT = seed.acme.branches.DT;
    const get = async (qs = '') => (await owner.get(`/api/pos/reports/business-day${qs}`)).json();
    const before = await get();
    const sales = (await owner.get('/api/pos/reports/sales')).json();
    const commission = (await owner.get('/api/pos/reports/commission')).json();
    expect(before.days).toHaveLength(1);
    expect(before.totals).toMatchObject({ bills: sales.totals.bills, sales: sales.totals.net, tips: 50, commission: commission.totals.commission, expenses: 0 });
    expect(before.totals.netProfit).toBeCloseTo(sales.totals.net - commission.totals.commission, 2);
    expect(before.days[0].staff.map((s: any) => s.name).sort()).toEqual(['Dana Downtown', 'Mark Manager']);

    const entry = (date: string, body: object) => owner.post('/api/pos/cashbook/entries', { date, branchId: DT, type: 'reduce', paidTo: 'Shop', reason: 'Supplies', ...body });
    expect((await entry(before.today, { amount: 45.5 })).statusCode).toBe(200); // an expense unless told otherwise
    expect((await entry(before.today, { amount: 1000, paidTo: 'Bank', reason: 'Deposit', isExpense: false })).statusCode).toBe(200);
    expect((await entry(before.today, { amount: 200, type: 'add' })).statusCode).toBe(200); // cash added is never an expense
    await entry('2026-01-05', { amount: 30 }); // a day with an expense and no sales is a loss
    await entry('2026-01-06', { amount: 500, isExpense: false }); // only a deposit: not listed

    const after = await get();
    expect(after.totals.expenses).toBe(45.5);
    expect(after.totals.netProfit).toBeCloseTo(before.totals.netProfit - 45.5, 2);
    expect(after.days[0].expenseList).toMatchObject([{ paidTo: 'Shop', reason: 'Supplies', amount: 45.5 }]);
    expect(after.days[0].notExpenses).toMatchObject([{ paidTo: 'Bank', amount: 1000 }]);

    const jan = await get('?from=2026-01-01&to=2026-01-31');
    expect(jan.days.map((d: any) => [d.date, d.netProfit])).toEqual([['2026-01-05', -30]]);
    const mall = await get(`?branchId=${seed.acme.branches.MALL}`);
    expect(mall.totals).toMatchObject({ sales: 3000, commission: 0, expenses: 0, netProfit: 3000 });
  });

  it('is limited to the branches of the user and hidden from cashiers', async () => {
    const max = api(app, await login(app, 'ACME', 'acme.bm.mall'));
    expect((await max.get('/api/pos/reports/business-day')).json().totals).toMatchObject({ bills: 1, expenses: 0 });
    expect((await max.get(`/api/pos/reports/business-day?branchId=${seed.acme.branches.DT}`)).statusCode).toBe(400);
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    expect((await cashier.get('/api/pos/reports/business-day')).statusCode).toBe(403);
  });
});
