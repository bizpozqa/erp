/**
 * Single entry point for hosts that run one file (for example Hostinger Node.js hosting, which
 * expects the app to listen within a few seconds). The server starts listening right away; the
 * API answers 503 until the database is prepared (role, migrations, demo data) and the module
 * registry is synced. If preparing fails, it is retried with a growing delay while the server
 * stays up, and /api/health shows the phase and the last error.
 */
import { buildApp } from './app';
import { config } from './core/config';
import { describeError, setPhase, startup } from './core/startup';
import { pool } from './core/db';
import { bootstrap, requestFullBootstrap } from './db/bootstrap';
import { syncModuleRegistry } from './modules/registry/sync';

const app = await buildApp({ isReady: () => startup.ready });
await app.listen({ port: config.PORT, host: config.HOST });
console.log(`Biz ERP listening on port ${config.PORT}, preparing database...`);
// Open the runtime pool's first connection (TLS handshake, waking the database) in parallel.
pool.query('select 1').catch(() => {});

for (;;) {
  startup.attempt++;
  try {
    await bootstrap();
    setPhase('syncing module registry');
    await syncModuleRegistry();
    startup.ready = true;
    startup.lastError = null;
    setPhase('ready');
    break;
  } catch (err) {
    startup.lastError = `${startup.phase}: ${describeError(err)}`;
    // The runtime role's password was rejected: re-sync it (and everything else) next time.
    if ((err as { code?: string })?.code === '28P01') requestFullBootstrap();
    console.error(`[main] start-up attempt ${startup.attempt} failed during "${startup.phase}"`, err);
    const delay = Math.min(5_000 * startup.attempt, 60_000);
    await new Promise((r) => setTimeout(r, delay));
  }
}
