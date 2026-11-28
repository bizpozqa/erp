import { buildApp } from './app';
import { config } from './core/config';
import { syncModuleRegistry } from './modules/registry/sync';

await syncModuleRegistry();
const app = await buildApp();
await app.listen({ port: config.PORT, host: config.HOST });
console.log(`Biz ERP API listening on http://localhost:${config.PORT}`);
