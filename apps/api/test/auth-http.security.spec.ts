
import request from 'supertest';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import {
  AUTH_USER_ID,
  SESSION_ID,
  createAuthTestApp,
  FRONTEND_ORIGIN,
} from './auth-test-app.js';

type Harness = Awaited<
  ReturnType<typeof createAuthTestApp>
>;

let harness: Harness;

const ACCESS_COOKIE = 'tnm_access_dev=valid-access';
const VALID_BEARER = 'Bearer valid-access';

const LOGIN_PAYLOAD = {
  email: 'learner@example.com',
  password: 'example-password',
};

const MUTATION_PATH = '/api/test-auth/mutation';
const ADMIN_PATH = '/api/test-auth/admin-mutation';

async function csrfPair(authenticated = false) {
  const path = authenticated
    ? '/api/auth/csrf/session'
    : '/api/auth/csrf';

  const agent = request(harness.app.getHttpServer())
    .get(path);

  if (authenticated) {
    agent.set('Cookie', ACCESS_COOKIE);
  }

  const response = await agent;
  expect(response.status).toBe(200);

  const raw = response.headers['set-cookie'];
  const cookies = Array.isArray(raw) ? raw : [raw];

  const cookie = cookies.find(
    (value): value is string =>
      typeof value === 'string' &&
      value.startsWith('tnm_csrf_dev='),
  );

  if (!cookie) {
    throw new Error('CSRF cookie missing');
  }

  return {
    cookie: cookie.split(';')[0],
    token: response.body.csrfToken as string,
  };
}

function browserPost(
  path: string,
  cookie: string,
  token: string,
) {
  return request(harness.app.getHttpServer())
    .post(path)
    .set('Origin', FRONTEND_ORIGIN)
    .set('Cookie', cookie)
    .set('X-CSRF-Token', token);
}

function bearerPost(path = MUTATION_PATH) {
  return request(harness.app.getHttpServer())
    .post(path)
    .set('Authorization', VALID_BEARER);
}

describe('AuthModule HTTP security', () => {
  beforeEach(async () => {
    harness = await createAuthTestApp();
  });

  afterEach(async () => {
    await harness?.app.close();
  });

  describe('Authentication', () => {
    it('denies unauthenticated requests', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      ).get('/api/auth/me');

      expect(response.status).toBe(401);
    });

    it('accepts a valid access cookie', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set('Cookie', ACCESS_COOKIE);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        user: {
          id: 'user-id',
          role: 'learner',
        },
      });
    });

    it('accepts a verified Bearer JWT', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set('Authorization', VALID_BEARER);

      expect(response.status).toBe(200);
      expect(
        harness.verifier.verifyAccessToken,
      ).toHaveBeenCalledWith('valid-access');

      expect(
        harness.users.findByAuthUserId,
      ).toHaveBeenCalledWith(AUTH_USER_ID);

      expect(
        harness.sessionRecords.findUnique,
      ).toHaveBeenCalledWith({
        where: {
          id: SESSION_ID,
        },
        select: {
          user_id: true,
          not_after: true,
        },
      });
    });

    it('rejects an invalid JWT', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set(
          'Authorization',
          'Bearer invalid-access',
        );

      expect(response.status).toBe(401);
      expect(
        harness.sessionRecords.findUnique,
      ).not.toHaveBeenCalled();
    });

    it('rejects malformed credentials', async () => {
      for (const authorization of [
        'Basic abc123',
        'Bearer',
        'Bearer a b',
        'Bearer a,b',
      ]) {
        const response = await request(
          harness.app.getHttpServer(),
        )
          .get('/api/auth/me')
          .set('Authorization', authorization);

        expect(response.status).toBe(401);
      }
    });

    it('rejects mixed Bearer and Cookie', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set('Authorization', VALID_BEARER)
        .set('Cookie', ACCESS_COOKIE);

      expect(response.status).toBe(401);
      expect(
        harness.verifier.verifyAccessToken,
      ).not.toHaveBeenCalled();
    });

    it('rejects unknown accounts', async () => {
      harness.users.findByAuthUserId
        .mockResolvedValueOnce(null);

      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set('Authorization', VALID_BEARER);

      expect(response.status).toBe(401);
    });

    it('rejects suspended accounts', async () => {
      harness.users.findByAuthUserId
        .mockResolvedValueOnce({
          id: 'user-id',
          role: 'learner',
          status: 'suspended',
        });

      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set('Authorization', VALID_BEARER);

      expect(response.status).toBe(403);
    });

    it('rejects unauthorized application roles', async () => {
      harness.users.findByAuthUserId
        .mockResolvedValueOnce({
          id: 'user-id',
          role: 'superuser',
          status: 'active',
        });

      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set('Authorization', VALID_BEARER);

      expect(response.status).toBe(403);
    });

    it('does not return JWT from /me', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set('Authorization', VALID_BEARER);

      expect(response.status).toBe(200);
      expect(response.body.accessToken).toBeUndefined();
      expect(response.body.refreshToken).toBeUndefined();
      expect(response.headers['cache-control']).toBe(
        'no-store',
      );
    });
  });

  describe('Bearer JWT protected mutations', () => {
    it('allows a verified Bearer POST without CSRF', async () => {
      const response = await bearerPost().send({});

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        accepted: true,
        userId: 'user-id',
        role: 'learner',
        transport: 'bearer',
      });
      expect(harness.mutations).toHaveBeenCalledOnce();
    });

    it('rejects POST without credentials', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .post(MUTATION_PATH)
        .send({});

      expect(response.status).toBe(401);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('rejects an invalid Bearer POST', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .post(MUTATION_PATH)
        .set(
          'Authorization',
          'Bearer invalid-access',
        )
        .send({});

      expect(response.status).toBe(401);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('rejects mixed Cookie and Bearer on POST', async () => {
      const response = await bearerPost()
        .set('Cookie', ACCESS_COOKIE)
        .send({});

      expect(response.status).toBe(401);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('rejects a foreign Origin', async () => {
      const response = await bearerPost()
        .set('Origin', 'https://evil.example')
        .send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('rejects cross-site Fetch Metadata', async () => {
      const response = await bearerPost()
        .set('Sec-Fetch-Site', 'cross-site')
        .send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('rejects suspended users before mutation', async () => {
      harness.users.findByAuthUserId
        .mockResolvedValueOnce({
          id: 'user-id',
          role: 'learner',
          status: 'suspended',
        });

      const response = await bearerPost().send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });
  });

  describe('Session revocation and validity', () => {
    it('allows an active Supabase session', async () => {
      const response = await bearerPost().send({});

      expect(response.status).toBe(200);
      expect(
        harness.sessionRecords.findUnique,
      ).toHaveBeenCalledWith({
        where: { id: SESSION_ID },
        select: {
          user_id: true,
          not_after: true,
        },
      });
      expect(harness.mutations).toHaveBeenCalledOnce();
    });

    it('rejects a revoked session with a valid JWT', async () => {
      harness.sessionRecords.findUnique
        .mockResolvedValueOnce(null);

      const response = await bearerPost().send({});

      expect(response.status).toBe(401);
      expect(harness.mutations).not.toHaveBeenCalled();
      expect(
        harness.users.findByAuthUserId,
      ).not.toHaveBeenCalled();
    });

    it('rejects a session belonging to another user', async () => {
      harness.sessionRecords.findUnique
        .mockResolvedValueOnce({
          user_id:
            '33333333-3333-4333-8333-333333333333',
          not_after: null,
        });

      const response = await bearerPost().send({});

      expect(response.status).toBe(401);
      expect(harness.mutations).not.toHaveBeenCalled();
      expect(
        harness.users.findByAuthUserId,
      ).not.toHaveBeenCalled();
    });

    it('rejects a session whose not_after has passed', async () => {
      harness.sessionRecords.findUnique
        .mockResolvedValueOnce({
          user_id: AUTH_USER_ID,
          not_after: new Date(
            Date.now() - 60_000,
          ),
        });

      const response = await bearerPost().send({});

      expect(response.status).toBe(401);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('fails closed when session database lookup fails', async () => {
      harness.sessionRecords.findUnique
        .mockRejectedValueOnce(
          new Error('Simulated database failure'),
        );

      const response = await bearerPost().send({});

      expect(response.status).toBe(503);
      expect(harness.mutations).not.toHaveBeenCalled();
      expect(
        harness.users.findByAuthUserId,
      ).not.toHaveBeenCalled();
    });

    it('rejects the next request after session revocation', async () => {
      const first = await bearerPost().send({});

      expect(first.status).toBe(200);
      expect(harness.mutations).toHaveBeenCalledTimes(1);

      // Simulate Supabase removing the session
      // after a previously successful request.
      harness.sessionRecords.findUnique
        .mockResolvedValue(null);

      const second = await bearerPost().send({});

      expect(second.status).toBe(401);

      // The second request must not execute
      // any additional business mutation.
      expect(harness.mutations).toHaveBeenCalledTimes(1);
      expect(
        harness.sessionRecords.findUnique,
      ).toHaveBeenCalledTimes(2);
    });

    it('rejects revoked Cookie sessions as well as Bearer', async () => {
      harness.sessionRecords.findUnique
        .mockResolvedValueOnce(null);

      const response = await request(
        harness.app.getHttpServer(),
      )
        .get('/api/auth/me')
        .set('Cookie', ACCESS_COOKIE);

      expect(response.status).toBe(401);
      expect(
        harness.users.findByAuthUserId,
      ).not.toHaveBeenCalled();
    });
  });

  describe('Cookie CSRF protected mutations', () => {
    it('requires CSRF even with a valid access cookie', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .post(MUTATION_PATH)
        .set('Origin', FRONTEND_ORIGIN)
        .set('Cookie', ACCESS_COOKIE)
        .send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('accepts a session-bound CSRF pair', async () => {
      const { cookie, token } = await csrfPair(true);

      const response = await browserPost(
        MUTATION_PATH,
        `${ACCESS_COOKIE}; ${cookie}`,
        token,
      ).send({});

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        accepted: true,
        userId: 'user-id',
        role: 'learner',
        transport: 'cookie',
      });
      expect(harness.mutations).toHaveBeenCalledOnce();
    });

    it('rejects anonymous CSRF on an authenticated mutation', async () => {
      const { cookie, token } = await csrfPair(false);

      const response = await browserPost(
        MUTATION_PATH,
        `${ACCESS_COOKIE}; ${cookie}`,
        token,
      ).send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('rejects missing Origin with valid CSRF', async () => {
      const { cookie, token } = await csrfPair(true);

      const response = await request(
        harness.app.getHttpServer(),
      )
        .post(MUTATION_PATH)
        .set(
          'Cookie',
          `${ACCESS_COOKIE}; ${cookie}`,
        )
        .set('X-CSRF-Token', token)
        .send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('rejects an incorrect CSRF token', async () => {
      const { cookie } = await csrfPair(true);

      const response = await browserPost(
        MUTATION_PATH,
        `${ACCESS_COOKIE}; ${cookie}`,
        'invalid-csrf-token',
      ).send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });
  });

  describe('Role-based access control', () => {
    it('rejects learner access to admin mutation', async () => {
      const response =
        await bearerPost(ADMIN_PATH).send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });

    it('allows an active admin from database', async () => {
      harness.users.findByAuthUserId
        .mockResolvedValueOnce({
          id: 'admin-id',
          role: 'admin',
          status: 'active',
        });

      const response =
        await bearerPost(ADMIN_PATH).send({});

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        accepted: true,
        userId: 'admin-id',
        role: 'admin',
        transport: 'bearer',
      });
      expect(harness.mutations).toHaveBeenCalledOnce();
    });

    it('rejects admin access to learner-only mutation', async () => {
      harness.users.findByAuthUserId
        .mockResolvedValueOnce({
          id: 'admin-id',
          role: 'admin',
          status: 'active',
        });

      const response = await bearerPost().send({});

      expect(response.status).toBe(403);
      expect(harness.mutations).not.toHaveBeenCalled();
    });
  });

  describe('Website authentication lifecycle', () => {
    it('issues an HttpOnly CSRF cookie without caching', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      ).get('/api/auth/csrf');

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe(
        'no-store',
      );
      expect(
        JSON.stringify(response.headers['set-cookie']),
      ).toContain('HttpOnly');
      expect(typeof response.body.csrfToken).toBe('string');
    });

    it('rejects login without Origin', async () => {
      const { cookie, token } = await csrfPair();

      const response = await request(
        harness.app.getHttpServer(),
      )
        .post('/api/auth/login')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send(LOGIN_PAYLOAD);

      expect(response.status).toBe(403);
    });

    it('rejects login with foreign Origin', async () => {
      const { cookie, token } = await csrfPair();

      const response = await request(
        harness.app.getHttpServer(),
      )
        .post('/api/auth/login')
        .set('Origin', 'https://evil.example')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send(LOGIN_PAYLOAD);

      expect(response.status).toBe(403);
    });

    it('rejects login without CSRF token', async () => {
      const { cookie } = await csrfPair();

      const response = await request(
        harness.app.getHttpServer(),
      )
        .post('/api/auth/login')
        .set('Origin', FRONTEND_ORIGIN)
        .set('Cookie', cookie)
        .send(LOGIN_PAYLOAD);

      expect(response.status).toBe(403);
    });

    it('rejects cross-site login', async () => {
      const { cookie, token } = await csrfPair();

      const response = await browserPost(
        '/api/auth/login',
        cookie,
        token,
      )
        .set('Sec-Fetch-Site', 'cross-site')
        .send(LOGIN_PAYLOAD);

      expect(response.status).toBe(403);
    });

    it('does not bypass public login CSRF using Bearer', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .post('/api/auth/login')
        .set('Authorization', VALID_BEARER)
        .set('Origin', FRONTEND_ORIGIN)
        .send(LOGIN_PAYLOAD);

      expect(response.status).toBe(403);
      expect(
        harness.sessions.signInWithPassword,
      ).not.toHaveBeenCalled();
    });

    it('logs in without returning raw tokens', async () => {
      const { cookie, token } = await csrfPair();

      const response = await browserPost(
        '/api/auth/login',
        cookie,
        token,
      ).send(LOGIN_PAYLOAD);

      expect(response.status).toBe(200);
      expect(response.body.user).toEqual({
        id: 'user-id',
        role: 'learner',
      });
      expect(response.body.accessToken).toBeUndefined();
      expect(response.body.refreshToken).toBeUndefined();

      const raw = response.headers['set-cookie'];
      const cookies = (
        Array.isArray(raw) ? raw : [raw]
      ).join('\n');

      expect(cookies).toContain('tnm_access_dev=');
      expect(cookies).toContain('tnm_refresh_dev=');
      expect(cookies).toContain('HttpOnly');
    });

    it('rejects extra fields in login DTO', async () => {
      const { cookie, token } = await csrfPair();

      const response = await browserPost(
        '/api/auth/login',
        cookie,
        token,
      ).send({
        ...LOGIN_PAYLOAD,
        role: 'admin',
      });

      expect(response.status).toBe(400);
    });

    it('requires a refresh cookie', async () => {
      const { cookie, token } = await csrfPair();

      const response = await browserPost(
        '/api/auth/refresh',
        cookie,
        token,
      ).send({});

      expect(response.status).toBe(401);
    });

    it('refreshes with valid CSRF and refresh cookie', async () => {
      const { cookie, token } = await csrfPair();

      const response = await browserPost(
        '/api/auth/refresh',
        [
          cookie,
          'tnm_access_dev=expired-access',
          'tnm_refresh_dev=valid-refresh',
        ].join('; '),
        token,
      ).send({});

      expect(response.status).toBe(200);
      expect(
        harness.sessions.refreshSession,
      ).toHaveBeenCalledWith('valid-refresh');
      expect(response.body.csrfToken).toBeTruthy();
    });

    it('logs out and clears cookies', async () => {
      const { cookie, token } = await csrfPair(true);

      const response = await browserPost(
        '/api/auth/logout',
        [
          cookie,
          'tnm_access_dev=valid-access',
          'tnm_refresh_dev=valid-refresh',
        ].join('; '),
        token,
      ).send({});

      expect(response.status).toBe(204);
      expect(
        harness.sessions.revokeSessionWithOutcome,
      ).toHaveBeenCalledWith(
        'valid-access',
      );

      const raw = response.headers['set-cookie'];
      const cookies = (
        Array.isArray(raw) ? raw : [raw]
      ).join('\n');

      expect(cookies).toContain('tnm_access_dev=');
      expect(cookies).toContain('tnm_refresh_dev=');
      expect(cookies).toContain('tnm_csrf_dev=');
    });

    it('does not revoke sessions without CSRF', async () => {
      const response = await request(
        harness.app.getHttpServer(),
      )
        .post('/api/auth/logout')
        .set('Origin', FRONTEND_ORIGIN)
        .set(
          'Cookie',
          'tnm_refresh_dev=valid-refresh',
        )
        .send({});

      expect(response.status).toBe(401);
      expect(
        harness.sessions.revokeSessionWithOutcome,
      ).not.toHaveBeenCalled();
    });
  });
});
