import { UnauthorizedException } from '@nestjs/common';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createAuthTestApp, FRONTEND_ORIGIN } from '../auth-test-app.js';

describe('S1 Auth V5 admission', () => {
  it('CC-429-01 keeps the login window distinct from the default and lets the user retry after cooldown', async () => {
    const start = Date.now();
    let elapsed = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => start + elapsed);
    const harness = await createAuthTestApp(true, { apiErrorFilter: true });
    try {
      const client = request.agent(harness.app.getHttpServer());
      const csrf = await client.get('/api/auth/csrf').expect(200);
      const login = harness.flows.webPasswordLogin;
      login.mockResolvedValue({ body: { state: 'account_selection_required', accounts: [] } });
      for (let attempt = 0; attempt < 5; attempt += 1) {
        login.mockRejectedValueOnce(new UnauthorizedException('Authentication failed'));
      }
      const submit = (password: string) => client.post('/api/auth/login')
        .set('Origin', FRONTEND_ORIGIN)
        .set('X-CSRF-Token', csrf.body.csrfToken)
        .send({ email: 'synthetic-learner@example.test', password });

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await submit('invalid-fixture-password').expect(401);
      }
      const limited = await submit('invalid-fixture-password').expect(429);
      expect(limited.headers['retry-after']).toBe('60');
      expect(limited.body).toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' });
      expect(limited.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(limited.body.requestId).toBe(limited.headers['x-request-id']);
      expect(login).toHaveBeenCalledTimes(5);

      const me = await client.get('/api/auth/me').expect(401);
      expect(me.headers['x-ratelimit-limit']).toBe('120');
      expect(me.headers['x-ratelimit-remaining']).toBe('119');

      elapsed = 60_001;
      const accepted = await submit('valid-fixture-password').expect(200);
      expect(accepted.body.state).toBe('account_selection_required');
      expect(login).toHaveBeenCalledTimes(6);
      expect(harness.accounts.login).not.toHaveBeenCalled();
    } finally {
      await harness.app.close();
      clock.mockRestore();
      vi.restoreAllMocks();
    }
  });
});
