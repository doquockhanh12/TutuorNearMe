import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { request } from 'node:https';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Synthetic upstreams exercise Nginx itself; they do not prove Regula or Staging acceptance.
test('real Nginx Document proxy wire contract', { skip: !process.env.NGINX_TEST_BINARY, timeout: 30000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'tnm-ekyc-proxy-')).replaceAll('\\', '/');
  mkdirSync(join(root, 'logs'));
  mkdirSync(join(root, 'temp'));
  let authStatus = 204, providerStatus = 200;
  const authorized = [], uploaded = [];
  const auth = createServer((req, res) => {
    authorized.push({ method: req.method, path: req.url, headers: req.headers });
    const allowed = req.headers['x-ekyc-internal-key'] === 'synthetic-internal-key'
      && req.headers.authorization === 'Bearer synthetic-grant';
    res.writeHead(allowed ? authStatus : 401, { 'Content-Type': 'application/json' });
    res.end('private-auth-canary');
  });
  const provider = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    uploaded.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
    res.writeHead(providerStatus, { 'Content-Type': 'application/octet-stream', 'Set-Cookie': 'private-provider-cookie' });
    res.end(providerStatus === 200 ? Buffer.from([0, 255, 17]) : 'private-provider-error-canary');
  });
  const listen = async server => { await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); return server.address().port; };
  const authPort = await listen(auth), providerPort = await listen(provider);
  const reserve = createServer(); const proxyPort = await listen(reserve);
  await new Promise(resolve => reserve.close(resolve));
  const close = server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
  let child;
  try {
    execFileSync(process.env.OPENSSL_TEST_BINARY || 'openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', join(root, 'key.pem'), '-out', join(root, 'cert.pem'), '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore', windowsHide: true });
    writeFileSync(join(root, 'auth.conf'), 'proxy_set_header X-Ekyc-Internal-Key "synthetic-internal-key";');
    const values = { EKYC_DOCREADER_PRIVATE_UPSTREAM: `127.0.0.1:${providerPort}`, EKYC_FACE_PRIVATE_UPSTREAM: `127.0.0.1:${providerPort}`, EKYC_NEST_PRIVATE_UPSTREAM: `127.0.0.1:${authPort}`,
      EKYC_DOCUMENT_UPLOAD_HOST: 'localhost', EKYC_UPLOAD_TLS_CERT: `${root}/cert.pem`, EKYC_UPLOAD_TLS_KEY: `${root}/key.pem`,
      EKYC_UPLOAD_MAX_BODY_SIZE: '2k', EKYC_UPLOAD_BODY_TIMEOUT: '3s', EKYC_UPLOAD_READ_TIMEOUT: '3s',
      EKYC_UPLOAD_SEND_TIMEOUT: '3s', EKYC_UPLOAD_RATE: '5r/s', EKYC_UPLOAD_RATE_BURST: '10' };
    const template = readFileSync(new URL('./regula-document-gateway.conf.template', import.meta.url), 'utf8')
      .replace(/\$\{([A-Z_]+)\}/g, (_, key) => { assert.ok(key in values, `Unknown placeholder ${key}`); return values[key]; })
      .replace('listen 443 ssl;', `listen 127.0.0.1:${proxyPort} ssl;`)
      .replaceAll('/etc/nginx/ekyc/internal-auth-secret-header.conf', `${root}/auth.conf`)
      .replaceAll('/var/log/nginx/', `${root}/logs/`);
    writeFileSync(join(root, 'nginx.conf'), `daemon off; master_process off; pid logs/nginx.pid; events { worker_connections 256; } http { ${template} }`);
    const args = ['-p', root + '/', '-c', 'nginx.conf'];
    execFileSync(process.env.NGINX_TEST_BINARY, ['-t', ...args], { stdio: 'pipe', windowsHide: true });
    child = spawn(process.env.NGINX_TEST_BINARY, args, { stdio: 'ignore', windowsHide: true });
    const call = (path, { method = 'POST', body = Buffer.from([0, 255, 2]), headers = {} } = {}) => new Promise((resolve, reject) => {
      // Only this isolated localhost fixture uses a generated self-signed test certificate.
      const req = request({ hostname: '127.0.0.1', port: proxyPort, path, method, rejectUnauthorized: false,
        headers: { Authorization: 'Bearer synthetic-grant', 'X-Kyc-Verification-Id': 'synthetic-verification',
          'Content-Type': 'application/octet-stream', 'Content-Length': body.length, ...headers }, timeout: 4000 }, res => {
        const chunks = []; res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Fixture request timeout'))); req.end(body);
    });
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try { ready = (await call('/unknown')).status === 404; if (ready) break; } catch { /* Wait only for this child to listen. */ }
      await delay(50);
    }
    assert.ok(ready, 'Test proxy must start');
    const transactionId = '66666666-6666-4666-8666-666666666666';
    const path = `/api/v2/transaction/${transactionId}?sig=synthetic%2B%2F%3D&rawImages=true`;
    await t.test('preserves signed query and binary body; strips credentials and cookies', async () => {
      const bytes = Buffer.from([0, 255, 2, 13, 10, 128]);
      const response = await call(path, { body: bytes, headers: { Cookie: 'synthetic-cookie', 'X-Client-Key': 'synthetic-client-key', 'X-Unlisted': 'private-canary' } });
      assert.equal(response.status, 200); assert.deepEqual(response.body, Buffer.from([0, 255, 17]));
      assert.equal(response.headers['set-cookie'], undefined); assert.match(response.headers['x-request-id'], /^[a-f0-9]{32}$/);
      const received = uploaded.at(-1); assert.equal(received.url, path); assert.deepEqual(received.body, bytes);
      for (const name of ['authorization', 'cookie', 'x-kyc-verification-id', 'x-ekyc-internal-key', 'x-unlisted']) assert.equal(received.headers[name], undefined);
      assert.equal(received.headers['x-client-key'], 'synthetic-client-key');
      const internal = authorized.at(-1); assert.equal(internal.method, 'GET');
      assert.equal(internal.path, '/api/internal/ekyc/upload/authorize');
      assert.equal(internal.headers['x-upload-method'], 'POST'); assert.equal(internal.headers['x-upload-path'], path.split('?')[0]);
      assert.equal(internal.headers.cookie, undefined); assert.equal(internal.headers['x-unlisted'], undefined);
    });
    await t.test('Face uploads preserve the SDK client key and bytes while stripping application credentials', async () => {
      const bytes = Buffer.from([0, 255, 2, 13, 10, 128]);
      const clientKey = 'synthetic-face-protocol-key';
      for (const route of ['/api/v2/liveness/start', '/api/v2/liveness', '/api/v2/liveness/video']) {
        const response = await call(route, { body: bytes, headers: { 'X-Client-Key': clientKey,
          Cookie: 'synthetic-cookie', 'X-Unlisted': 'private-canary' } });
        assert.equal(response.status, 200);
        const received = uploaded.at(-1);
        assert.equal(received.url, route); assert.deepEqual(received.body, bytes);
        assert.equal(received.headers['x-client-key'], clientKey);
        for (const name of ['authorization', 'cookie', 'x-kyc-verification-id', 'x-ekyc-internal-key', 'x-unlisted']) {
          assert.equal(received.headers[name], undefined);
        }
        assert.equal(authorized.at(-1).path, '/api/internal/ekyc/upload/face/authorize');
        assert.equal(authorized.at(-1).headers['x-client-key'], undefined);
      }
      const logs = readFileSync(join(root, 'logs/ekyc-upload-access.log'), 'utf8');
      assert.ok(!logs.includes(clientKey));
    });
    await delay(250);
    await t.test('unauthorized requests and unavailable authorization never reach Regula', async () => {
      const count = uploaded.length;
      for (const status of [401, 403, 503]) { authStatus = status; const response = await call(path); assert.equal(response.status, status === 503 ? 403 : status); }
      authStatus = 204; assert.equal(uploaded.length, count);
    });
    await delay(250);
    await t.test('forbidden paths, methods, large bodies and provider errors remain safe', async () => {
      assert.equal((await call(path, { method: 'GET' })).status, 405);
      assert.equal((await call(`/api/v2/transaction/${transactionId}/process`)).status, 404);
      assert.equal((await call(path, { body: Buffer.alloc(3000) })).status, 413);
      providerStatus = 500; const response = await call(path); providerStatus = 200;
      assert.equal(response.status, 502); assert.equal(response.body.toString(), '{"code":"KYC_PROVIDER_UPSTREAM_UNAVAILABLE"}');
    });
    await delay(250);
    await t.test('rate limits return 429; logs exclude identifiers, grant and sig', async () => {
      const responses = await Promise.all(Array.from({ length: 20 }, () => call(path)));
      assert.ok(responses.some(response => response.status === 429));
      const logs = readFileSync(join(root, 'logs/ekyc-upload-access.log'), 'utf8');
      for (const value of [transactionId, 'synthetic-grant', 'synthetic%2B', '?sig=', 'synthetic-cookie']) assert.ok(!logs.includes(value));
      assert.ok(logs.includes('/api/v2/transaction/:transactionId'));
    });
  } finally {
    if (child && child.exitCode === null) { const exited = new Promise(resolve => child.once('exit', resolve)); child.kill(); await exited; }
    await close(auth); await close(provider);
  }
});
