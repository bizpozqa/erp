/** Public website: plans, contact form, self-service sign up with email verification, reset without company code. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool, schema, withSystem } from '../src/core/db';
import { outbox } from '../src/core/mailer';
import { freshDb, login, makeApp } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
const anon = (url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { 'x-requested-with': 't' }, payload: payload as any });
const tokenIn = (text: string) => text.match(/token=([\w-]+)/)![1];

beforeAll(async () => {
  await freshDb();
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('public website', () => {
  it('lists active plans without signing in', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/public/plans' });
    expect(res.statusCode).toBe(200);
    expect(res.json().items.length).toBeGreaterThan(0);
    expect(res.json().items[0]).toHaveProperty('monthlyPrice');
  });

  it('stores contact messages and validates them', async () => {
    expect((await anon('/api/public/contact', { name: 'A', email: 'bad', message: '' })).statusCode).toBe(400);
    const ok = await anon('/api/public/contact', { name: 'Sara', email: 'sara@example.com', message: 'Tell me more please' });
    expect(ok.statusCode).toBe(200);
    const rows = await withSystem((tx) => tx.select().from(schema.contactMessages));
    expect(rows).toHaveLength(1);
  });

  it('sign up: email link, set password, signed in as owner of a new trial company', async () => {
    outbox.length = 0;
    const res = await anon('/api/public/signup', { businessName: 'Glow Salon', fullName: 'Mona Ali', email: 'Mona@Example.com' });
    expect(res.statusCode).toBe(200);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe('mona@example.com');
    const token = tokenIn(outbox[0].text);

    expect((await app.inject({ method: 'GET', url: `/api/public/signup/verify?token=${'x'.repeat(40)}` })).statusCode).toBe(400);
    const v = await app.inject({ method: 'GET', url: `/api/public/signup/verify?token=${token}` });
    expect(v.json()).toMatchObject({ email: 'mona@example.com', businessName: 'Glow Salon' });

    expect((await anon('/api/public/signup/complete', { token, password: 'short' })).statusCode).toBe(400);
    const done = await anon('/api/public/signup/complete', { token, password: 'Glow@12345' });
    expect(done.statusCode).toBe(200);
    expect(done.json().companyCode).toBe('GLOWSALON');
    const cookie = String(done.headers['set-cookie']).split(';')[0];
    const me = (await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).json();
    expect(me.kind).toBe('user');
    expect(me.user.isOwner).toBe(true);
    expect(me.subscriptionStatus).toBe('trial');

    // The link works once only.
    expect((await anon('/api/public/signup/complete', { token, password: 'Glow@12345' })).statusCode).toBe(400);
    // Signing in with the code, the email and the chosen password works.
    await login(app, 'GLOWSALON', 'mona@example.com', 'Glow@12345');
  });

  it('a second sign up with the same email gets a reminder, not a second company', async () => {
    outbox.length = 0;
    const res = await anon('/api/public/signup', { businessName: 'Glow Salon', fullName: 'Mona Ali', email: 'mona@example.com' });
    expect(res.statusCode).toBe(200);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].text).toContain('GLOWSALON');
    expect(outbox[0].text).not.toContain('token=');
  });

  it('a same-named business gets a different company code', async () => {
    outbox.length = 0;
    await anon('/api/public/signup', { businessName: 'Glow Salon', fullName: 'Other', email: 'other@example.com' });
    const done = await anon('/api/public/signup/complete', { token: tokenIn(outbox[0].text), password: 'Other@12345' });
    expect(done.json().companyCode).toBe('GLOWSALON2');
  });

  it('forgot password works with just the email (no company code)', async () => {
    outbox.length = 0;
    const res = await anon('/api/auth/forgot-password', { email: 'mona@example.com' });
    expect(res.statusCode).toBe(200);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].text).toContain('GLOWSALON');
    expect((await anon('/api/auth/reset-password', { token: tokenIn(outbox[0].text), newPassword: 'New@123456' })).statusCode).toBe(200);
    await login(app, 'GLOWSALON', 'mona@example.com', 'New@123456');
  });
});
