/**
 * Start-up: make sure the runtime database role exists, apply migrations, and load the demo data
 * once when SEED_DEMO=true and the database has no platform users yet.
 *
 * Hosts like Hostinger stop an idle app and start it again on the next visit, so this runs on
 * every cold start. It uses a single connection, and when the database is already up to date
 * (role present, newest migration applied, demo data present if wanted) it returns after one
 * check instead of taking the lock and re-running every step.
 *
 * Usage: node dist/bootstrap.js (run before node dist/server.js), or node dist/main.js for both.
 */
import pg from 'pg';
import { config } from '../core/config';
import { describeError, setPhase, startup, startupClientOptions } from '../core/startup';
import { applyMigrations, latestMigrationMillis } from './migrate';

let forceFull = false;
/** Run every step on the next bootstrap, e.g. after the runtime role's password was rejected. */
export function requestFullBootstrap() {
  forceFull = true;
}

async function connect(url: string): Promise<pg.Client> {
  let last: unknown;
  for (let i = 0; i < 10; i++) {
    const client = new pg.Client({ connectionString: url, ...startupClientOptions });
    try {
      await client.connect();
      return client;
    } catch (err) {
      last = err;
      startup.lastError = `connecting to database: ${describeError(err)}`;
      console.warn(`[bootstrap] database not reachable yet: ${describeError(err)}`);
      await client.end().catch(() => {});
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  // Keep the driver's reason (wrong password, SSL, unknown host...) so it shows on /api/health.
  throw new Error(`Database not reachable: ${describeError(last)}`);
}

async function isUpToDate(client: pg.Client): Promise<boolean> {
  const { rows } = await client.query(
    `select exists(select 1 from pg_roles where rolname = $1) as role,
            to_regclass('drizzle.__drizzle_migrations') is not null as migrations,
            to_regclass('public.platform_users') is not null as users`,
    [config.DATABASE_APP_ROLE],
  );
  const s = rows[0];
  if (process.env.DATABASE_APP_PASSWORD && !s.role) return false;
  if (!s.migrations) return false;
  const latest = await client.query('select coalesce(max(created_at), 0)::bigint as at from drizzle.__drizzle_migrations');
  if (Number(latest.rows[0].at) < latestMigrationMillis()) return false;
  if (process.env.SEED_DEMO === 'true') {
    if (!s.users || (await countPlatformUsers(client)) === 0) return false;
  }
  return true;
}

async function countPlatformUsers(client: pg.Client): Promise<number> {
  // Row-Level Security applies to the table owner too, so read in bypass mode.
  await client.query("select set_config('app.bypass', 'on', false)");
  try {
    const { rows } = await client.query('select count(*)::int as n from platform_users');
    return rows[0].n;
  } finally {
    await client.query("select set_config('app.bypass', '', false)");
  }
}

async function ensureAppRole(client: pg.Client) {
  const password = process.env.DATABASE_APP_PASSWORD;
  if (!password) return;
  const role = config.DATABASE_APP_ROLE;
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error('Invalid DATABASE_APP_ROLE');
  const { rows } = await client.query('select 1 from pg_roles where rolname = $1', [role]);
  const lit = (await client.query('select quote_literal($1) as q', [password])).rows[0].q as string;
  if (rows.length) {
    // Keep the password in sync when allowed; an existing role managed elsewhere is fine as is.
    await client.query(`ALTER ROLE "${role}" WITH LOGIN PASSWORD ${lit}`).catch((err) => console.warn(`[bootstrap] could not update role ${role}: ${err.message}`));
  } else {
    await client.query(`CREATE ROLE "${role}" LOGIN PASSWORD ${lit} NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`);
  }
}

export async function bootstrap() {
  const ownerUrl = config.DATABASE_OWNER_URL ?? config.DATABASE_URL;
  setPhase('connecting to database');
  const client = await connect(ownerUrl);
  try {
    setPhase('checking database');
    if (!forceFull && (await isUpToDate(client))) {
      console.log('[bootstrap] database is up to date');
      return;
    }
    // Several app processes may start at once: let one prepare the database while the others
    // wait. The wait is bounded so a stuck holder cannot keep this process starting forever.
    setPhase('waiting for start-up lock');
    await client.query("set lock_timeout = '120s'");
    await client.query('select pg_advisory_lock(7242001)');
    try {
      await prepare(client);
      forceFull = false;
    } finally {
      await client.query('select pg_advisory_unlock(7242001)').catch(() => {});
    }
  } finally {
    await client.end().catch(() => {});
  }
}

async function prepare(client: pg.Client) {
  setPhase('checking database role');
  await ensureAppRole(client);
  setPhase('applying migrations');
  await applyMigrations(client);
  console.log('[bootstrap] migrations applied');

  if (process.env.SEED_DEMO === 'true') {
    setPhase('checking demo data');
    if ((await countPlatformUsers(client)) === 0) {
      const { seed } = await import('./seed/index');
      await seed();
      console.log('[bootstrap] demo data loaded');
    }
    // Demo services, products and packages for the demo company (adds only what is missing).
    const { ensureDemoCatalog } = await import('./seed/catalog');
    const { added } = await ensureDemoCatalog();
    if (added) console.log(`[bootstrap] added ${added} demo catalog items`);
  }
}

if (/bootstrap\.(js|ts)$/.test(process.argv[1] ?? '')) {
  bootstrap()
    .then(async () => {
      const { pool } = await import('../core/db');
      await pool.end();
    })
    .catch((err) => {
      console.error('[bootstrap] failed', err);
      process.exit(1);
    });
}
