/**
 * Single entry point for hosts that run one file (for example Hostinger Node.js hosting):
 * prepare the database, then start the server.
 */
import { bootstrap } from './db/bootstrap';

await bootstrap();
await import('./server');
