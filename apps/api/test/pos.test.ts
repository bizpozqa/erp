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

describe('Day open', () => {
  it('only cashiers work in shifts; the owner sells straight away', async () => {
    const st = (await owner.get('/api/pos/shift')).json();
    expect(st).toMatchObject({ shift: null, required: false });
    expect((await owner.post('/api/pos/shift/open')).statusCode).toBe(400);
    const sold = await owner.post('/api/pos/sales', { items: [{ itemId: ids.BP02, quantity: 1 }], payments: [{ paymentTypeId: pay.CASH, amount: 650 }] });
    expect(sold.statusCode).toBe(201);
    expect(sold.json().shiftId).toBe(null);
    expect(sold.json().businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('a cashier must Day Open before selling', async () => {
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    expect((await cashier.get('/api/pos/shift')).json()).toMatchObject({ shift: null, required: true });
    const r = await cashier.post('/api/pos/sales', { items: [{ itemId: ids.BP02, quantity: 1 }], payments: [{ paymentTypeId: pay.CASH, amount: 650 }] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.message).toContain('Day Open');
  });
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

  it('lists staff in the order set on Masters → Users', async () => {
    const before = (await owner.get('/api/pos/catalog')).json().staff.map((s: any) => s.id);
    const reversed = [...before].reverse();
    const r = await owner.put('/api/users/order', { ids: reversed });
    expect(r.statusCode).toBe(200);
    expect((await owner.get('/api/pos/catalog')).json().staff.map((s: any) => s.id)).toEqual(reversed);
    // The users list follows the same order.
    const list = (await owner.get('/api/users?pageSize=100')).json().items.map((u: any) => u.id).filter((id: string) => reversed.includes(id));
    expect(list).toEqual(reversed);
    // Duplicates and users from another company are refused.
    expect((await owner.put('/api/users/order', { ids: [reversed[0], reversed[0]] })).statusCode).toBe(400);
    expect((await owner.put('/api/users/order', { ids: [reversed[0], seed.globex.users.owner] })).statusCode).toBe(400);
    // A cashier cannot rearrange staff.
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    expect((await cashier.put('/api/users/order', { ids: reversed })).statusCode).toBe(403);
    await owner.put('/api/users/order', { ids: before });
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
      payments: [{ paymentTypeId: pay.CASH, amount: 1500 }],
    });
    expect(r.statusCode).toBe(201);
    const s = r.json();
    expect(s.invoiceNo).toBe('INV-000002'); // INV-000001 is the owner's sale in 'Day open'
    expect(s.subtotal).toBe('1550.00');
    expect(s.discountAmount).toBe('155.00');
    expect(s.total).toBe('1395.00');
    expect(s.changeDue).toBe('105.00');
    expect(s.payments).toMatchObject([{ paymentTypeName: 'Cash', amount: '1500.00' }]);
    expect(s.items[1].staffName).toBe('Dana Downtown');
    expect((await owner.post('/api/pos/sales', { items: [{ itemId: ids.PK01, quantity: 1 }], payments: [{ paymentTypeId: pay.CASH, amount: 3000 }] })).statusCode).toBe(400);
    const r2 = await owner.post('/api/pos/sales', { items: [{ itemId: ids.PK01, quantity: 1, staffUserId: seed.acme.users.bmDowntown }], discount: { type: 'amount', value: 100 }, payments: [{ paymentTypeId: pay.FAWRAN, amount: 2900, reference: 'FW123' }] });
    expect(r2.json().invoiceNo).toBe('INV-000003');
    expect(r2.json().total).toBe('2900.00');
  });

  it('refuses bad sales', async () => {
    const base = { payments: [{ paymentTypeId: pay.CASH, amount: 99999 }] };
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.SV01, quantity: 1 }] })).json().error.message).toContain('Choose the staff');
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.SV01, quantity: 1, staffUserId: seed.acme.users.cashierMall }] })).statusCode).toBe(400);
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.BP01, quantity: 1 }], discount: { type: 'percent', value: 120 } })).statusCode).toBe(400);
    expect((await owner.post('/api/pos/sales', { ...base, items: [{ itemId: ids.BP01, quantity: 1 }], discount: { type: 'amount', value: 5000 } })).statusCode).toBe(400);
    expect((await owner.post('/api/pos/sales', { payments: [{ paymentTypeId: pay.FAWRAN, amount: 99999 }], items: [{ itemId: ids.BP01, quantity: 1 }] })).json().error.message).toContain('reference');
    expect((await owner.post('/api/pos/sales', { payments: [{ paymentTypeId: pay.CASH, amount: 10 }], items: [{ itemId: ids.BP01, quantity: 1 }] })).statusCode).toBe(400);
  });

  it('splits a bill across payment types and adds a tip', async () => {
    // BP02 650 + tip 50 = 700: 400 card + 350 cash, 50 change
    const r = await owner.post('/api/pos/sales', {
      items: [{ itemId: ids.BP02, quantity: 1 }],
      tip: { amount: 50, staffUserId: seed.acme.users.bmDowntown },
      payments: [{ paymentTypeId: pay.CARD, amount: 400 }, { paymentTypeId: pay.CASH, amount: 350 }],
    });
    expect(r.statusCode).toBe(201);
    const s = r.json();
    expect(s.subtotal).toBe('650.00');
    expect(s.tipAmount).toBe('50.00');
    expect(s.tipStaffName).toBe('Dana Downtown');
    expect(s.total).toBe('700.00');
    expect(s.amountReceived).toBe('750.00');
    expect(s.changeDue).toBe('50.00');
    expect(s.paymentTypeName).toBe('Card + Cash');
    expect(s.payments.map((p: any) => [p.paymentTypeName, p.amount])).toEqual([['Card', '400.00'], ['Cash', '350.00']]);

    const items = [{ itemId: ids.BP02, quantity: 1 }];
    // not enough
    expect((await owner.post('/api/pos/sales', { items, payments: [{ paymentTypeId: pay.CARD, amount: 300 }, { paymentTypeId: pay.CASH, amount: 300 }] })).json().error.message).toContain('still to pay');
    // card cannot give change
    expect((await owner.post('/api/pos/sales', { items, payments: [{ paymentTypeId: pay.CARD, amount: 700 }] })).json().error.message).toContain('Only cash');
    // each Fawran payment needs its reference
    expect((await owner.post('/api/pos/sales', { items, payments: [{ paymentTypeId: pay.CASH, amount: 300 }, { paymentTypeId: pay.FAWRAN, amount: 350 }] })).json().error.message).toContain('reference');
    // tip staff must work in the branch
    expect((await owner.post('/api/pos/sales', { items, tip: { amount: 5, staffUserId: seed.acme.users.cashierMall }, payments: [{ paymentTypeId: pay.CASH, amount: 655 }] })).statusCode).toBe(400);
    // shared tip
    const shared = (await owner.post('/api/pos/sales', { items, tip: { amount: 10 }, payments: [{ paymentTypeId: pay.CASH, amount: 660 }] })).json();
    expect([shared.tipAmount, shared.tipStaffName, shared.changeDue]).toEqual(['10.00', null, '0.00']);
  });

  it('a cashier can sell and give a bill discount, but not see other people’s sales', async () => {
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    expect((await cashier.post('/api/pos/shift/open')).statusCode).toBe(201);
    const ok = await cashier.post('/api/pos/sales', { items: [{ itemId: ids.BP02, quantity: 1 }], payments: [{ paymentTypeId: pay.CARD, amount: 650 }] });
    expect(ok.statusCode).toBe(201);
    expect((await cashier.get(`/api/pos/sales/${ok.json().id}`)).statusCode).toBe(200);
    expect((await cashier.post('/api/pos/sales', { items: [{ itemId: ids.BP02, quantity: 1 }], payments: [{ paymentTypeId: pay.CARD, amount: 645 }], discount: { type: 'amount', value: 5 } })).statusCode).toBe(201);
    // A cashier's services go to the cashier without asking.
    const cat = (await cashier.get('/api/pos/catalog')).json();
    expect(cat.canDiscount).toBe(true);
    expect(cat.defaultStaffId).toBe(seed.acme.users.cashier);
    expect((await owner.get('/api/pos/catalog')).json().defaultStaffId).toBe(null);
    expect((await cashier.get('/api/pos/sales')).statusCode).toBe(403);
  });

  it('other companies cannot see the sales', async () => {
    const globex = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    const list = (await owner.get('/api/pos/sales')).json();
    expect((await globex.get(`/api/pos/sales/${list.items[0].id}`)).statusCode).toBe(404);
    expect((await globex.get('/api/pos/sales')).json().total).toBe(0);
  });
});

describe('Stock', () => {
  it('is set per branch in Products, shown in POS and reduced by sales (packages reduce their products)', async () => {
    // BP01 tracked with 10 in Downtown; BP02 not tracked
    const put = await owner.put(`/api/products/${ids.BP01}`, { code: 'BP01', name: 'POS terminal', price: 2450, stock: 10 });
    expect(put.statusCode).toBe(200);
    const list = (await owner.get('/api/products', { search: 'BP0' })).json().items;
    expect(Object.fromEntries(list.map((i: any) => [i.code, i.stock]))).toEqual({ BP01: 10, BP02: null });
    // Leaving stock empty on edit keeps it
    await owner.put(`/api/products/${ids.BP01}`, { code: 'BP01', name: 'POS terminal', price: 2450 });
    expect((await owner.get(`/api/products/${ids.BP01}`)).json().stock).toBe(10);

    const r = await owner.post('/api/pos/sales', {
      items: [{ itemId: ids.BP01, quantity: 2 }, { itemId: ids.BP02, quantity: 1 }, { itemId: ids.PK01, quantity: 1, staffUserId: seed.acme.users.bmDowntown }],
      payments: [{ paymentTypeId: pay.CASH, amount: 100000 }],
    });
    expect(r.statusCode).toBe(201);
    const cat = (await owner.get('/api/pos/catalog')).json().items;
    const stock = Object.fromEntries(cat.map((i: any) => [i.code, i.stock]));
    expect(stock).toEqual({ BP01: 7, BP02: null, PK01: null, SV01: null }); // 10 - 2 sold - 1 in the package

    // Another branch has its own (untracked) stock
    await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.MALL });
    expect((await owner.get(`/api/products/${ids.BP01}`)).json().stock).toBe(null);
    await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.DT });
  });

  it('puts the items sold most in the last 10 days first', async () => {
    const cat = (await owner.get('/api/pos/catalog')).json().items;
    const sold = cat.map((i: any) => i.sold10);
    expect(sold).toEqual([...sold].sort((x: number, y: number) => y - x));
    expect(sold[0]).toBeGreaterThan(0);
    const unsold = cat.filter((i: any) => i.sold10 === 0).map((i: any) => i.name);
    expect(unsold).toEqual([...unsold].sort((x: string, y: string) => x.localeCompare(y)));
    // Another branch has sold nothing yet, so it is plain A to Z.
    await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.MALL });
    const mall = (await owner.get('/api/pos/catalog')).json().items;
    await owner.post('/api/auth/switch-branch', { branchId: seed.acme.branches.DT });
    expect(mall.every((i: any) => i.sold10 === 0)).toBe(true);
  });

  it('can be set from the Excel upload', async () => {
    const r = await owner.post('/api/products/import', { updateExisting: true, rows: [{ code: 'BP02', name: 'Printer', price: 650, stock: 25 }] });
    expect(r.json().succeeded ?? r.json().ok ?? r.statusCode).toBeTruthy();
    expect((await owner.get(`/api/products/${ids.BP02}`)).json().stock).toBe(25);
  });
});

describe('Close day report', () => {
  it('shows the cashier their own sales, payments and top items, then closes the day', async () => {
    const cashier = api(app, await login(app, 'ACME', 'acme.cashier'));
    // cashier already opened a day above and sold 1 x BP02 by card (650) and 1 x BP02 by card with 5 off (645)
    await cashier.post('/api/pos/sales', {
      items: [{ itemId: ids.BP02, quantity: 2 }, { itemId: ids.SV01, quantity: 1, staffUserId: seed.acme.users.cashier }],
      payments: [{ paymentTypeId: pay.CARD, amount: 1000 }, { paymentTypeId: pay.CASH, amount: 600 }], // 1550 due, 50 change
      discount: null,
    });
    const rep = (await cashier.get('/api/pos/shift/report')).json();
    expect(rep.bills).toBe(3);
    expect(rep.sales).toBe(2845);
    expect(Object.fromEntries(rep.payments.map((p: any) => [p.name, p.amount]))).toEqual({ Cash: 550, Card: 2295, Fawran: 0 });
    expect(rep.topProduct).toMatchObject({ name: 'Printer', quantity: 4 });
    expect(rep.topService).toMatchObject({ name: 'Installation', quantity: 1 });
    expect(rep.topPackage).toBe(null);
    // the owner's sales are not in the cashier's report
    expect(rep.cashier).toBe('Casey Cashier');

    // Recent bills tab: this shift's bills, newest first, with View opening the receipt
    const recent = (await cashier.get('/api/pos/shift/bills')).json();
    expect(recent.count).toBe(3);
    expect(recent.total).toBe(2845);
    expect(recent.bills[0]).toMatchObject({ items: 3, payments: ['Card', 'Cash'] });
    expect(recent.bills[0].invoiceNo > recent.bills[2].invoiceNo).toBe(true);
    expect((await cashier.get(`/api/pos/sales/${recent.bills[0].id}`)).statusCode).toBe(200);

    // My Sales Report: bills they rang up, and services they did (after discount)
    const day = (await cashier.get('/api/pos/shift')).json().shift.businessDate;
    const mine = (await cashier.get(`/api/pos/my-report?from=${day}&to=${day}`)).json();
    expect(mine.days).toHaveLength(1);
    expect(mine.days[0]).toMatchObject({ date: day, bills: 3, services: 1, amount: 250 });
    expect(mine.totals).toMatchObject({ bills: 3, services: 1, amount: 250 });
    expect((await cashier.get('/api/pos/my-report?from=2026-12-10&to=2026-12-01')).statusCode).toBe(400);
    // The owner's own report does not include the cashier's bills
    const ownerDay = (await owner.get(`/api/pos/my-report?from=${day}&to=${day}`)).json();
    expect(ownerDay.totals.bills).not.toBe(3);

    const closed = await cashier.post('/api/pos/shift/close');
    expect(closed.statusCode).toBe(200);
    expect(closed.json().bills).toBe(3);
    expect((await cashier.get('/api/pos/shift')).json().shift).toBe(null);
    expect((await cashier.post('/api/pos/sales', { items: [{ itemId: ids.BP02, quantity: 1 }], payments: [{ paymentTypeId: pay.CARD, amount: 650 }] })).statusCode).toBe(400);
    // A new day starts with an empty report
    await cashier.post('/api/pos/shift/open');
    expect((await cashier.get('/api/pos/shift/report')).json().bills).toBe(0);
  });
});

describe('Customers at the till', () => {
  let custId = '';
  it('adds a customer with name and mobile, ignoring spaces in the number', async () => {
    const r = await owner.post('/api/pos/customers', { name: 'Sara Ahmed', mobile: '5555 1234' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ name: 'Sara Ahmed', mobile: '55551234' });
    custId = r.json().id;
    await owner.post('/api/pos/customers', { name: 'Omar Khan', mobile: '+974 6600 7788' });
  });

  it('refuses a second customer with the same mobile, and bad input', async () => {
    const dup = await owner.post('/api/pos/customers', { name: 'Someone Else', mobile: '5555-1234' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.message).toContain('Sara Ahmed');
    expect((await owner.post('/api/pos/customers', { name: 'X', mobile: '12' })).statusCode).toBe(400);
  });

  it('finds customers by part of the name or the mobile number', async () => {
    const names = async (q: string) => (await owner.get(`/api/pos/customers?q=${encodeURIComponent(q)}`)).json().items.map((c: any) => c.name);
    expect(await names('sara')).toEqual(['Sara Ahmed']);
    expect(await names('1234')).toEqual(['Sara Ahmed']);
    expect(await names('6600 77')).toEqual(['Omar Khan']);
    expect(await names('khan')).toEqual(['Omar Khan']);
    expect(await names('%')).toEqual([]);
    expect((await names('')).length).toBe(2);
  });

  it('keeps the customer on the sale, and other companies cannot see them', async () => {
    const r = await owner.post('/api/pos/sales', { customerId: custId, items: [{ itemId: ids.BP02, quantity: 1 }], payments: [{ paymentTypeId: pay.CASH, amount: 650 }] });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ customerId: custId, customerName: 'Sara Ahmed', customerMobile: '55551234' });
    const globex = api(app, await login(app, 'GLOBEX', 'globex.owner'));
    expect((await globex.get('/api/pos/customers?q=sara')).json().items ?? []).toEqual([]);
  });
});

describe('Open price', () => {
  it('lets the cashier price an open price service; other items keep their saved price', async () => {
    const created = await owner.post('/api/services', { code: 'CUSTOM', name: 'Custom service', price: 0, openPrice: 'active' });
    expect(created.statusCode).toBe(201);
    expect(created.json().openPrice).toBe(true);
    // Products never have open price.
    const prod = await owner.post('/api/products', { code: 'OP01', name: 'Fixed product', price: 10, openPrice: true });
    expect(prod.json().openPrice).toBe(false);

    const cat = (await owner.get('/api/pos/catalog')).json();
    expect(cat.items.find((i: { code: string }) => i.code === 'CUSTOM').openPrice).toBe(true);
    expect(cat.items.find((i: { code: string }) => i.code === 'SV01').openPrice).toBe(false);

    const staff = seed.acme.users.bmDowntown;
    const r = await owner.post('/api/pos/sales', {
      items: [
        { itemId: created.json().id, quantity: 2, staffUserId: staff, unitPrice: 75.5 },
        { itemId: ids.SV01, quantity: 1, staffUserId: staff, unitPrice: 1 }, // ignored: SV01 is not open price
      ],
      payments: [{ paymentTypeId: pay.CASH, amount: 401 }],
    });
    expect(r.statusCode).toBe(201);
    const s = r.json();
    expect(s.items[0]).toMatchObject({ unitPrice: '75.50', lineTotal: '151.00' });
    expect(s.items[1]).toMatchObject({ unitPrice: '250.00', lineTotal: '250.00' });
    expect(s.total).toBe('401.00');

    // No price typed: the saved selling price is used. Negative prices are refused.
    const id = created.json().id;
    const r2 = await owner.post('/api/pos/sales', { items: [{ itemId: id, quantity: 1, staffUserId: staff, unitPrice: -5 }], payments: [{ paymentTypeId: pay.CASH, amount: 1 }] });
    expect(r2.statusCode).toBe(400);

    // Turning it off again.
    const off = await owner.put(`/api/services/${id}`, { code: 'CUSTOM', name: 'Custom service', price: 0, openPrice: 'inactive' });
    expect(off.json().openPrice).toBe(false);
  });
});

describe('Favorite services', () => {
  it('puts favorite services first on POS Billing and in the services list', async () => {
    const created = await owner.post('/api/services', { code: 'ZZFAV', name: 'Zz favorite service', price: 30, favorite: 'yes' });
    expect(created.statusCode).toBe(201);
    expect(created.json().favorite).toBe(true);
    // Products are never favorites.
    const prod = await owner.post('/api/products', { code: 'FAVP', name: 'Product', price: 10, favorite: true });
    expect(prod.json().favorite).toBe(false);

    const cat = (await owner.get('/api/pos/catalog')).json();
    expect(cat.items[0]).toMatchObject({ code: 'ZZFAV', favorite: true });
    const list = (await owner.get('/api/services')).json();
    expect(list.items[0]).toMatchObject({ code: 'ZZFAV', favorite: true });

    const id = created.json().id;
    const off = await owner.put(`/api/services/${id}`, { code: 'ZZFAV', name: 'Zz favorite service', price: 30, favorite: false });
    expect(off.json().favorite).toBe(false);
    expect((await owner.get('/api/pos/catalog')).json().items[0].code).not.toBe('ZZFAV');
  });
});
