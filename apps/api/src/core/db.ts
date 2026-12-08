/**
 * Database access with tenant isolation.
 *
 * NEVER query tenant data with the bare `db` object. Use:
 *   - withTenant(tenantId, tx => ...)  for anything done on behalf of a tenant user
 *   - withSystem(tx => ...)            for platform admin work and auth bootstrap
 *
 * Both open a transaction and set transaction-local settings that the PostgreSQL RLS policies
 * read (see db/migrations/0001_security.sql). Outside them, tenant tables return no rows.
 */
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../db/schema';
import { config } from './config';

// Return DATE columns as plain 'YYYY-MM-DD' strings, not JS Dates shifted by time zone.
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 20, connectionTimeoutMillis: 15_000, keepAlive: true });
export const db = drizzle(pool, { schema });

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export async function withTenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!tenantId) throw new Error('withTenant called without a tenant id');
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return fn(tx);
  });
}

export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.bypass', 'on', true)`);
    return fn(tx);
  });
}

export { schema };
