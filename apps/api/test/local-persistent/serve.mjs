import { loadContext, ports } from './runtime.mjs';
import { startApi } from './api.mjs';

const ctx = await loadContext();
const { app, base } = await startApi(ctx, ports.api, { browserOrigin: 'http://127.0.0.1:5173' });
console.log(`Persistent LOCAL TEST API: ${base}/api — TEST MONEY, NO REAL VALUE`);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await app.close(); process.exit(0); });
