/**
 * Container start-up: make sure the runtime database role exists, apply migrations, and load the
 * demo data once when SEED_DEMO=true and the database has no companies yet.
 * Usage: node dist/bootstrap.js (run before node dist/server.js), or node dist/main.js for both.
 */
import pg from 'pg';
import { config } from '../core/config';
import { describeError, setPhase, startup, startupClientOptions } from '../core/startup';
import { runMigrations } from './migrate';

async function ensureAppRole(ownerUrl: string) {
  const password = process.env.DATABASE_APP_PASSWORD;
  if (!password) return;
  const role = config.DATABASE_APP_ROLE;
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error('Invalid DATABASE_APP_ROLE');
  const client = new pg.Client({ connectionString: ownerUrl, ...startupClientOptions });
  await client.connect();
  try {
    const { rows } = await client.query('select 1 from pg_roles where rolname = $1', [role]);
    const lit = (await client.query('select quote_literal($1) as q', [password])).rows[0].q as string;
    if (rows.length) {
      // Keep the password in sync when allowed; an existing role managed elsewhere is fine as is.
      await client.query(`ALTER ROLE "${role}" WITH LOGIN PASSWORD ${lit}`).catch((err) => console.warn(`[bootstrap] could not update role ${role}: ${err.message}`));
    }
    else await client.query(`CREATE ROLE "${role}" LOGIN PASSWORD ${lit} NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`);
  } finally {
    await client.end();
  }
}

async function waitForDb(url: string) {
  let last: unknown;
  for (let i = 0; i < 10; i++) {
    const client = new pg.Client({ connectionString: url, ...startupClientOptions });
    try {
      await client.connect();
      await client.query('select 1');
      await client.end();
      return;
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

export async function bootstrap() {
  const ownerUrl = config.DATABASE_OWNER_URL ?? config.DATABASE_URL;
  setPhase('connecting to database');
  await waitForDb(ownerUrl);
  // Several app processes may start at once: let one prepare the database while the others wait.
  // The wait is bounded so a stuck holder cannot keep this process starting forever.
  setPhase('waiting for start-up lock');
  const lock = new pg.Client({ connectionString: ownerUrl, ...startupClientOptions });
  await lock.connect();
  try {
    await lock.query("set lock_timeout = '120s'");
    await lock.query('select pg_advisory_lock(7242001)');
    await prepare(ownerUrl);
  } finally {
    await lock.query('select pg_advisory_unlock(7242001)').catch(() => {});
    await lock.end();
  }
}

async function prepare(ownerUrl: string) {
  setPhase('checking database role');
  await ensureAppRole(ownerUrl);
  setPhase('applying migrations');
  await runMigrations(ownerUrl);
  console.log('[bootstrap] migrations applied');

  if (process.env.SEED_DEMO === 'true') {
    setPhase('checking demo data');
    const client = new pg.Client({ connectionString: ownerUrl, ...startupClientOptions });
    await client.connect();
    // Row-Level Security applies to the table owner too, so read in bypass mode.
    await client.query("select set_config('app.bypass', 'on', false)");
    const { rows } = await client.query('select count(*)::int as n from platform_users');
    await client.end();
    if (rows[0].n === 0) {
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
