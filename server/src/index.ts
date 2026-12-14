import { buildApp } from './app.js';
import { config } from './config.js';
import { migrate } from './db/migrate.js';

const app = await buildApp({ logger: true });
await migrate(false);
await app.listen({ port: config.port, host: config.host });
console.log(`HomeRow server listening on http://localhost:${config.port}`);
