/**
 * Single entry point for hosts that run one file (for example Hostinger Node.js hosting, which
 * expects the app to listen within a few seconds). The server starts listening right away and
 * answers 503 until the database is prepared (role, migrations, demo data) and the module
 * registry is synced.
 */
import { buildApp } from './app';
import { config } from './core/config';
import { bootstrap } from './db/bootstrap';
import { syncModuleRegistry } from './modules/registry/sync';

let ready = false;
const app = await buildApp({ isReady: () => ready });
await app.listen({ port: config.PORT, host: config.HOST });
console.log(`Biz ERP listening on port ${config.PORT}, preparing database...`);

try {
  await bootstrap();
  await syncModuleRegistry();
  ready = true;
  console.log('[main] ready');
} catch (err) {
  console.error('[main] start-up failed', err);
  process.exit(1);
}
