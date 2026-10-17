import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { fundingKey, initialBalance, seedFinance, verifyFinance } from './finance.mjs';
import { loadContext, pool } from './runtime.mjs';
import { readAccounts } from './accounts.mjs';

export async function runFinanceSecurity(ctx) {
  const initial = await verifyFinance(ctx);
  const admin = pool(ctx), runtime = pool(ctx, { runtime: true });
  const results = [];
  const record = (name, details = {}) => results.push({ name, status: 'PASS', ...details });
  async function rollbackCase(db, action) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      return await action(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }
  async function denied(name, db, statement, values, code) {
    await rollbackCase(db, async client => {
      await assert.rejects(() => client.query(statement, values), error => error.code === code);
    });
    record(name, { expectedSqlState: code, actualSqlState: code, databaseChanged: false });
  }
  try {
    const wallet = (await runtime.query(`SELECT id FROM public.financial_accounts
      WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'`, [ctx.users[0].id])).rows[0].id;
    const clearing = (await runtime.query(`SELECT id FROM public.financial_accounts
      WHERE account_type='payment_clearing' AND currency='VND'`)).rows[0].id;
    const balance = async db => (await db.query(`SELECT balance_minor::text FROM public.financial_account_balances
      WHERE financial_account_id=$1`, [wallet])).rows[0].balance_minor;
    const pending = async (db, amount = '1') => {
      const tx = (await db.query(`INSERT INTO public.ledger_transactions
        (transaction_type,idempotency_key,description,metadata)
        VALUES ('deposit',$1,'TEST MONEY — NO REAL VALUE',$2) RETURNING id`,
      [`${ctx.namespace}:finance-probe:${randomUUID()}`, { namespace: ctx.namespace, testMoney: true }])).rows[0].id;
      await db.query(`INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
        VALUES ($1,$2,$4::bigint),($1,$3,-$4::bigint)`, [tx, wallet, clearing, amount]);
      return tx;
    };
    record('40 authoritative posted-only available balances via tnm_backend', initial);
    await denied('tnm_backend cannot create financial accounts', runtime,
      "INSERT INTO public.financial_accounts(account_type,currency) VALUES ('payment_clearing','XXX')", [], '42501');
    await denied('tnm_backend cannot create ledger transactions', runtime,
      "INSERT INTO public.ledger_transactions(transaction_type,idempotency_key) VALUES ('deposit',$1)",
      [`${ctx.namespace}:forbidden:${randomUUID()}`], '42501');
    await denied('tnm_backend cannot mutate wallet status', runtime,
      'UPDATE public.financial_accounts SET status=status WHERE id=$1', [wallet], '42501');
    await denied('tnm_backend cannot mutate posted ledger entries', runtime,
      `UPDATE public.ledger_entries SET amount_minor=amount_minor
       WHERE transaction_id=(SELECT id FROM public.ledger_transactions WHERE idempotency_key=$1)`,
      [fundingKey(ctx, ctx.users[0].id)], '42501');
    for (const role of ['anon', 'authenticated']) {
      await rollbackCase(admin, async db => {
        await db.query(`SET LOCAL ROLE ${role}`);
        await assert.rejects(() => db.query('SELECT * FROM public.financial_account_balances'),
          error => error.code === '42501');
      });
      record(`${role} direct database wallet reads denied`, { expectedSqlState: '42501', actualSqlState: '42501' });
    }
    await rollbackCase(admin, async db => {
      const before = await balance(db);
      await pending(db);
      assert.equal(await balance(db), before);
    });
    record('Pending entries do not affect authoritative available balance', { databaseChanged: false });
    await rollbackCase(admin, async db => {
      const tx = (await db.query(`INSERT INTO public.ledger_transactions(transaction_type,idempotency_key)
        VALUES ('deposit',$1) RETURNING id`, [`${ctx.namespace}:unbalanced:${randomUUID()}`])).rows[0].id;
      await db.query(`INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
        VALUES ($1,$2,1)`, [tx, wallet]);
      await assert.rejects(() => db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1", [tx]),
        error => error.code === 'P0001');
    });
    record('Single-entry posting rejected by actual ledger trigger', { expectedSqlState: 'P0001', actualSqlState: 'P0001', databaseChanged: false });
    await rollbackCase(admin, async db => {
      const tx = await pending(db);
      await db.query(`UPDATE public.ledger_entries SET amount_minor=-2
        WHERE transaction_id=$1 AND financial_account_id=$2`, [tx, clearing]);
      await assert.rejects(() => db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1", [tx]),
        error => error.code === 'P0001');
    });
    record('Two-entry unbalanced transaction cannot be posted', { expectedSqlState: 'P0001', actualSqlState: 'P0001', databaseChanged: false });
    await rollbackCase(admin, async db => {
      const tx = await pending(db, String(-BigInt(initialBalance) - 1n));
      await assert.rejects(() => db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1", [tx]),
        error => error.code === 'P0001');
    });
    record('Posted available balance cannot become negative', { databaseChanged: false });
    await denied('Posted funding transaction immutable even to fixture writer', admin,
      "UPDATE public.ledger_transactions SET description='changed' WHERE idempotency_key=$1",
      [fundingKey(ctx, ctx.users[0].id)], 'P0001');
    await denied('Funding idempotency key unique at database boundary', admin,
      "INSERT INTO public.ledger_transactions(transaction_type,idempotency_key) VALUES ('deposit',$1)",
      [fundingKey(ctx, ctx.users[0].id)], '23505');
    await rollbackCase(admin, async db => {
      const tx = await pending(db);
      await db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1", [tx]);
      assert.equal(await balance(db), String(BigInt(initialBalance) + 1n));
    });
    assert.equal(await balance(runtime), initialBalance);
    record('Posted funding inside rolled-back SQL transaction leaves no money', { databaseChanged: false });
    await rollbackCase(admin, async client => {
      await seedFinance({ ...ctx, client });
      await seedFinance({ ...ctx, client });
    });
    assert.deepEqual(await verifyFinance(ctx), initial);
    record('Two finance seed retries preserve 40 transactions / 80 entries / 1.2 billion VND', { databaseChanged: false });
    return results;
  } finally {
    await Promise.all([admin.end(), runtime.end()]);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await test('Persistent local finance integration and restricted-role permissions', async () => {
    const ctx = await loadContext();
    ctx.users = readAccounts(ctx);
    const results = await runFinanceSecurity(ctx);
    console.log(JSON.stringify({ suite: 'local-finance', results }, null, 2));
  });
}
