/**
 * Runs SQL migrations as the table-owner role, then grants the runtime role DML rights.
 * Usage: pnpm db:migrate
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../core/config';
import { startupClientOptions } from '../core/startup';

const here = path.dirname(fileURLToPath(import.meta.url));
export const migrationsFolder = path.join(here, 'migrations');

/** Timestamp of the newest migration shipped with this build (drizzle stores it as created_at). */
export function latestMigrationMillis(): number {
  const journal = JSON.parse(fs.readFileSync(path.join(migrationsFolder, 'meta', '_journal.json'), 'utf8'));
  return Math.max(0, ...journal.entries.map((e: { when: number }) => e.when));
}

/** Applies pending migrations on an open owner connection, then re-grants the runtime role. */
export async function applyMigrations(client: pg.Client) {
  await client.query(`select set_config('app.migrate_app_role', $1, false)`, [config.DATABASE_APP_ROLE]);
  await migrate(drizzle(client), { migrationsFolder });
  // Re-grant on every run so tables added by later migrations are covered too.
  await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${config.DATABASE_APP_ROLE}"`);
}

export async function runMigrations(url = config.DATABASE_OWNER_URL ?? config.DATABASE_URL) {
  const client = new pg.Client({ connectionString: url, ...startupClientOptions });
  await client.connect();
  try {
    await applyMigrations(client);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  runMigrations()
    .then(() => console.log('Migrations applied.'))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
