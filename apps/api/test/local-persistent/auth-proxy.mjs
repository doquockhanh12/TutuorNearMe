import { createServer } from 'node:https';
import { request } from 'node:http';
import { readFileSync } from 'node:fs';
import { readEnvironment, contextFromEnvironment, assertResources, ports } from './runtime.mjs';

const env = readEnvironment();
assertResources(env);
const ctx = contextFromEnvironment(env);
const server = createServer({ key: readFileSync(`${ctx.artifactDir}/localhost.key`), cert: readFileSync(ctx.certificate) }, (incoming, outgoing) => {
  if (incoming.url === '/_local-test/stop' && incoming.method === 'POST' && incoming.headers['x-local-test-control'] === env.markerSecret) {
    outgoing.writeHead(200).end(); setImmediate(() => { server.closeAllConnections(); server.close(() => process.exit(0)); }); return;
  }
  if (incoming.url === '/_local-test/health') { outgoing.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ environmentId: env.environmentId })); return; }
  if (!incoming.url?.startsWith('/auth/v1/')) { outgoing.writeHead(404).end(); return; }
  const upstream = request({ hostname: '127.0.0.1', port: ports.auth, path: incoming.url.slice('/auth/v1'.length),
    method: incoming.method, headers: incoming.headers, timeout: 15000 }, response => { outgoing.writeHead(response.statusCode ?? 502, response.headers); response.pipe(outgoing); });
  upstream.on('error', () => { if (!outgoing.headersSent) outgoing.writeHead(502); outgoing.end(); });
  upstream.on('timeout', () => upstream.destroy()); incoming.pipe(upstream);
});
server.listen(ports.proxy, '127.0.0.1');
for (const event of ['SIGINT', 'SIGTERM']) process.on(event, () => { server.closeAllConnections(); server.close(() => process.exit(0)); });
