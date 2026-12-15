import type { INestApplication } from '@nestjs/common';
import type { Pool } from 'pg';
import request from 'supertest';
import { expect } from 'vitest';
import { hashAccountPassword } from '../src/auth/account-password.js';

type FixtureRole = 'learner' | 'tutor' | 'admin' | 'super_admin';
type FixtureActor = {
  admin: Pool;
  authUserId: string;
  userId: string;
  email: string;
  password: string;
  role: FixtureRole;
};

export type V5FixtureSession = {
  token: string;
  accountId: string;
  accountContext: string;
};

export async function verifyV5FixtureContact({ admin, authUserId, email }: Pick<FixtureActor, 'admin' | 'authUserId' | 'email'>) {
  const database = new URL(admin.options.connectionString ?? '');
  const runId = process.env.AUTH02_TEST_RUN_ID;
  const origin = new URL(process.env.AUTH02_TEST_SUPABASE_URL ?? '');
  if (database.protocol !== 'postgresql:' || database.hostname !== '127.0.0.1' || database.username !== 'supabase_admin' ||
      !['/auth02_test', '/tnm_persistent_test'].includes(database.pathname) || !runId?.startsWith('auth02-disposable-') ||
      origin.protocol !== 'https:' || origin.hostname !== '127.0.0.1' || origin.pathname !== '/' ||
      origin.username || origin.password || origin.search || origin.hash || !email.endsWith('@example.test')) {
    throw new Error('V5 actor fixtures require the owned disposable PostgreSQL and GoTrue stack');
  }
  expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows).toEqual([{ run_id: runId }]);
  // GoTrue creates the disposable contacts up front. Never promote an
  // unverified identity inside a sign-in helper.
  const contact = await admin.query(
    'SELECT id FROM auth.users WHERE id=$1 AND lower(email)=lower($2) AND email_confirmed_at IS NOT NULL AND phone_confirmed_at IS NOT NULL',
    [authUserId, email],
  );
  expect(contact.rows).toEqual([{ id: authUserId }]);
}

export async function seedV5Fixture({ admin, authUserId, userId, email, password, role }: FixtureActor) {
  await verifyV5FixtureContact({ admin, authUserId, email });
  const passwordRecord = await hashAccountPassword(password);
  const customer = role === 'learner' || role === 'tutor';
  const db = await admin.connect();
  try {
    await db.query('BEGIN');
    expect((await db.query(`SELECT id FROM public.users WHERE id=$1 AND auth_user_id=$2 AND role::text=$3 FOR UPDATE`,
      [userId, authUserId, role])).rows).toEqual([{ id: userId }]);
    await db.query(`
      INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)
      ON CONFLICT(account_id) DO NOTHING
    `, [userId, customer ? null : passwordRecord]);
    if (customer) {
      await db.query(`
        INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES($1,$2)
        ON CONFLICT(auth_user_id) DO NOTHING
      `, [authUserId, passwordRecord]);
    }
    await db.query(`
      INSERT INTO tnm_private.account_login_grants(account_id,method) VALUES($1,'email_password')
      ON CONFLICT DO NOTHING
    `, [userId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

export async function loginV5Fixture({ app, ...actor }: FixtureActor & { app: INestApplication }): Promise<V5FixtureSession & { refreshToken: string }> {
  await seedV5Fixture(actor);
  const response = await request(app.getHttpServer()).post('/api/auth/login')
    .set('X-TNM-Client', 'native')
    .send({ email: actor.email, password: actor.password, role: actor.role });
  expect(response.status).toBe(200);
  expect(response.body.state).toBe('authenticated');
  expect(response.body.user).toEqual({ id: actor.userId, role: actor.role });
  expect(response.body.context.accountId).toBe(actor.userId);
  expect(response.body.context.context).toMatch(/^[a-f0-9-]{36}$/);
  expect(typeof response.body.tokens.accessToken).toBe('string');
  expect(typeof response.body.tokens.refreshToken).toBe('string');
  return {
    token: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
    accountId: response.body.context.accountId,
    accountContext: response.body.context.context,
  };
}

export function v5Headers(actor: V5FixtureSession): Record<string, string> {
  return {
    Authorization: 'Bearer ' + actor.token,
    'X-Account-Id': actor.accountId,
    'X-Account-Context': actor.accountContext,
  };
}
