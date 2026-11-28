import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../src/app';
import { runMigrations } from '../src/db/migrate';
import { DEMO_PASSWORD, seed } from '../src/db/seed';

export type Seed = Awaited<ReturnType<typeof seed>>;

/** Drops the test schema, migrates and seeds demo data. */
export async function freshDb(): Promise<Seed> {
  const c = new pg.Client({ connectionString: process.env.DATABASE_OWNER_URL });
  await c.connect();
  await c.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await c.end();
  await runMigrations(process.env.DATABASE_OWNER_URL);
  return seed();
}

export async function makeApp() {
  const app = await buildApp();
  await app.ready();
  return app;
}

export interface Session {
  cookie: string;
  csrf: string;
  me: any;
}

export async function login(app: FastifyInstance, companyCode: string, identifier: string, password = DEMO_PASSWORD) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-requested-with': 'test' }, payload: { companyCode, identifier, password } });
  if (res.statusCode !== 200) throw new Error(`login ${identifier} failed: ${res.statusCode} ${res.body}`);
  return sessionFrom(app, res);
}

export async function platformLogin(app: FastifyInstance, email = 'admin@bizerp.local', password = 'Admin@12345') {
  const res = await app.inject({ method: 'POST', url: '/api/auth/platform/login', headers: { 'x-requested-with': 'test' }, payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`platform login failed: ${res.body}`);
  return sessionFrom(app, res);
}

async function sessionFrom(app: FastifyInstance, res: any): Promise<Session> {
  const raw = res.headers['set-cookie'];
  const cookie = (Array.isArray(raw) ? raw[0] : raw).split(';')[0];
  const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
  const body = me.json();
  return { cookie, csrf: body.csrfToken, me: body };
}

/** Authenticated request helper: sends cookie + CSRF token. */
export function api(app: FastifyInstance, s: Session) {
  const call = (method: string, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method: method as any, url, payload: payload as any, headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, ...headers } });
  return {
    get: (url: string, headers?: Record<string, string>) => call('GET', url, undefined, headers),
    post: (url: string, body?: unknown, headers?: Record<string, string>) => call('POST', url, body ?? {}, headers),
    put: (url: string, body?: unknown) => call('PUT', url, body ?? {}),
    patch: (url: string, body?: unknown) => call('PATCH', url, body ?? {}),
    del: (url: string) => call('DELETE', url),
  };
}

export { DEMO_PASSWORD };
