/** Drops and recreates the public schema. Development and test only. */
import pg from 'pg';
import { config, isProd } from '../core/config';

if (isProd) throw new Error('Refusing to reset a production database.');
const client = new pg.Client({ connectionString: config.DATABASE_OWNER_URL });
await client.connect();
await client.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
await client.end();
console.log('Database reset.');
