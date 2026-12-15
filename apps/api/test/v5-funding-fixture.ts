import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';

/** Synthetic balanced test credit in the marked disposable Docker stack only. */
export async function seedV5FundingFixture(admin: Pool, userId: string, role: 'learner' | 'tutor') {
  const url = new URL(admin.options.connectionString ?? '');
  const run = process.env.AUTH02_TEST_RUN_ID;
  if (url.hostname !== '127.0.0.1' || url.username !== 'supabase_admin' ||
      !['/auth02_test', '/tnm_persistent_test'].includes(url.pathname) || !run?.startsWith('auth02-disposable-')) {
    throw new Error('Funding fixture requires the marked disposable local database');
  }
  const client = await admin.connect();
  try {
    await client.query('BEGIN');
    const marker = await client.query('SELECT run_id FROM public.auth02_test_environment');
    if (marker.rowCount !== 1 || marker.rows[0].run_id !== run) throw new Error('Disposable database marker mismatch');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`v5-test-credit:${userId}`]);
    const actor = await client.query('SELECT id FROM public.users WHERE id=$1 AND role=$2 AND status=\'active\' AND identity_verification_status=\'verified\'', [userId, role]);
    if (actor.rowCount !== 1) throw new Error('Funding fixture actor must be active and verified');
    await client.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1) ON CONFLICT DO NOTHING', [userId]);
    await client.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING", [userId]);
    if (role === 'learner') {
      const key = `v5-synthetic-test-credit:${userId}`;
      const existing = await client.query('SELECT id FROM public.ledger_transactions WHERE idempotency_key=$1', [key]);
      if (!existing.rowCount) {
        await client.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$1,
          (SELECT id FROM public.financial_accounts WHERE account_type='payment_clearing' AND owner_user_id IS NULL AND currency='VND'),
          (SELECT id FROM public.financial_accounts WHERE account_type='user_available' AND owner_user_id=$2 AND currency='VND'),
          50000000,$3)`, [randomUUID(), userId, key]);
      }
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
