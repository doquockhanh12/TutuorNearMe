import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe.runIf(process.env.AUTH02_LOCAL_INTEGRATION === '1')('Built production bootstrap on the restricted disposable database', () => {
  let child: ChildProcess;
  let base: string;
  let output = '';
  const origin = 'https://127.0.0.1:3000';

  beforeAll(async () => {
    const database = new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);
    if (database.hostname !== '127.0.0.1' || database.username !== 'tnm_backend' || database.pathname !== '/auth02_test'
      || !process.env.AUTH02_TEST_RUN_ID?.startsWith('auth02-disposable-')) throw new Error('Disposable runtime only');
    const socket = createServer();
    await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
    const address = socket.address();
    if (!address || typeof address === 'string') throw new Error('No local test port');
    const port = address.port;
    await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['dist/main.js'], { cwd: process.cwd(), windowsHide: true,
      env: { ...process.env, NODE_ENV: 'production', PORT: String(port), DATABASE_URL: database.href,
        SUPABASE_URL: process.env.AUTH02_TEST_SUPABASE_URL!, SUPABASE_PUBLISHABLE_KEY: 'local-test-public-key',
        AUTH_SESSION_REGISTRY_MODE: 'enforced', AUTH_SESSION_ADMISSION_READY: 'true',
        APP_ORIGIN: origin, FRONTEND_URL: origin, CSRF_HMAC_KEY: randomBytes(32).toString('base64url') },
      stdio: ['ignore', 'pipe', 'pipe'] });
    // Keep bounded output in memory; never print environment or raw startup failures.
    child.stdout?.on('data', chunk => { output = (output + chunk.toString()).slice(-32768); });
    child.stderr?.on('data', () => undefined);
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error('Built bootstrap exited before readiness');
      try { await fetch(`${base}/api/health`); return; } catch { /* Wait for the owned listener. */ }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error('Built bootstrap readiness timeout');
  }, 40000);
  afterAll(async () => {
    if (child && child.exitCode === null) {
      const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
      child.kill(); await exited;
    }
  });

  it('permits exact configured production CORS including Bearer/CSRF headers without granting another origin', async () => {
    const headers = { Origin: origin, 'Access-Control-Request-Method': 'PUT',
      'Access-Control-Request-Headers': 'authorization,x-csrf-token,idempotency-key,x-account-id,x-account-context' };
    const allowed = await fetch(`${base}/api/tutors/me/availability`, { method: 'OPTIONS', headers });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('access-control-allow-origin')).toBe(origin);
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');
    const allowedHeaders = allowed.headers.get('access-control-allow-headers')?.toLowerCase().split(/\s*,\s*/);
    expect(allowedHeaders).toEqual(expect.arrayContaining(['authorization', 'x-csrf-token', 'idempotency-key', 'x-account-id', 'x-account-context']));
    expect(allowed.headers.get('access-control-allow-methods')).toContain('PUT');
    const denied = await fetch(`${base}/api/tutors/me/availability`, { method: 'OPTIONS', headers: { ...headers, Origin: 'https://foreign.invalid' } });
    expect(denied.headers.get('access-control-allow-origin')).not.toBe('https://foreign.invalid');
    expect(denied.headers.get('access-control-allow-origin')).not.toBe('*');
  });

  it('keeps database probes authenticated and correlates safe error bodies with bounded redacted logs', async () => {
    expect((await fetch(`${base}/api/health`)).status).toBe(401);
    const probe = await fetch(`${base}/api/health/db`);
    expect(probe.status).toBe(401);
    const response = await fetch(`${base}/api/requests/never-log-secret?token=never-log-secret`, {
      headers: { Authorization: 'Bearer never-log-secret', 'X-Request-Id': 'forged-id',
        'X-Account-Id': '00000000-0000-4000-8000-000000000001', 'X-Account-Context': '00000000-0000-4000-8000-000000000002' } });
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toMatchObject({ statusCode: 401, error: 'Unauthorized', code: 'AUTH_SESSION_INVALID', requestId: response.headers.get('x-request-id') });
    expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(output).toContain(body.requestId);
    expect(output).not.toMatch(/never-log-secret|forged-id/);
  });
});
