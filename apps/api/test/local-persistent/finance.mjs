import assert from 'node:assert/strict';
import { loadContext, pool } from './runtime.mjs';

export const initialBalance = '30000000';
export const financeVersion = 'finance-v1';
export const testMoneyNotice = 'TEST MONEY — NO REAL VALUE';

export function fundingKey(ctx, userId) {
  return `${ctx.namespace}:${financeVersion}:${userId}`;
}

async function checkFinanceSchema(db) {
  const tables = ['financial_accounts', 'ledger_transactions', 'ledger_entries'];
  const relations = (await db.query(`SELECT c.relname,c.relrowsecurity,c.reloptions
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY($1::text[])`,
  [[...tables, 'financial_account_balances']])).rows;
  assert.equal(relations.length, 4, 'Missing finance table/view');
  for (const table of tables) {
    assert.equal(relations.find(row => row.relname === table)?.relrowsecurity, true, `RLS disabled: ${table}`);
  }
  assert.ok(relations.find(row => row.relname === 'financial_account_balances')?.reloptions?.includes('security_invoker=true'));
  const triggers = (await db.query(`SELECT t.tgname,t.tgenabled,p.proname,p.prosecdef
    FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY($1::text[]) AND NOT t.tgisinternal`, [tables])).rows;
  for (const [name, fn] of [['ledger_entries_guard_trg', 'guard_ledger_entry_mutation'],
    ['ledger_transactions_guard_trg', 'guard_ledger_transaction_posting'],
    ['ledger_transactions_sensitive_metadata_v3_trg', 'reject_sensitive_ledger_metadata_v3']]) {
    const trigger = triggers.find(row => row.tgname === name);
    assert.ok(trigger && ['O', 'A'].includes(trigger.tgenabled), `Missing/disabled finance trigger: ${name}`);
    assert.equal(trigger.proname, fn);
    assert.equal(trigger.prosecdef, false);
  }
  const constraints = (await db.query(`SELECT co.conname,co.convalidated,pg_get_constraintdef(co.oid) AS definition
    FROM pg_constraint co JOIN pg_class c ON c.oid=co.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY($1::text[])`, [tables])).rows;
  for (const [name, pattern] of [
    ['financial_accounts_check', /owner_user_id IS NOT NULL.*owner_user_id IS NULL/],
    ['financial_accounts_account_type_check', /user_available.*payment_clearing/],
    ['financial_accounts_owner_user_id_fkey', /REFERENCES users\(id\) ON DELETE RESTRICT/],
    ['ledger_entries_amount_minor_check', /amount_minor <> 0/],
    ['ledger_entries_transaction_id_fkey', /REFERENCES ledger_transactions\(id\)/],
    ['ledger_entries_financial_account_id_fkey', /REFERENCES financial_accounts\(id\)/],
    ['ledger_transactions_posted_at_ck', /posted_at IS NOT NULL.*posted_at IS NULL/],
    ['ledger_transactions_status_check', /pending.*posted.*voided/],
  ]) {
    const constraint = constraints.find(row => row.conname === name);
    assert.ok(constraint?.convalidated, `Missing/unvalidated finance constraint: ${name}`);
    assert.match(constraint.definition, pattern);
  }
  const indexes = (await db.query(`SELECT c.relname,i.indisvalid,i.indisunique
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY($1::text[])`,
  [['financial_accounts_user_available_uq', 'financial_accounts_platform_type_uq', 'ledger_transactions_idempotency_key_key']])).rows;
  assert.equal(indexes.length, 3);
  assert.ok(indexes.every(index => index.indisvalid && index.indisunique));
  for (const table of [...tables, 'financial_account_balances']) {
    const grants = (await db.query(`SELECT has_table_privilege('tnm_backend',$1,'SELECT') AS readable,
      has_table_privilege('tnm_backend',$1,'INSERT,UPDATE,DELETE') AS writable,
      has_table_privilege('anon',$1,'SELECT') AS anonymous,
      has_table_privilege('authenticated',$1,'SELECT') AS browser`, [`public.${table}`])).rows[0];
    assert.equal(grants.readable, true, `Runtime finance read missing: ${table}`);
    assert.equal(grants.writable, false, `Unexpected runtime finance write: ${table}`);
    assert.equal(grants.anonymous, false, `Anonymous finance exposure: ${table}`);
    assert.equal(grants.browser, false, `Browser finance exposure: ${table}`);
  }
}

async function checkedContext(ctx) {
  const current = await loadContext();
  for (const key of ['environmentId', 'namespace', 'dbName', 'adminDatabaseUrl', 'runtimeDatabaseUrl']) {
    if (ctx[key] !== current[key]) throw new Error(`Untrusted finance context: ${key}`);
  }
  assert.equal(ctx.users?.length, 40, 'Finance requires exactly 40 fixture users');
  assert.equal(new Set(ctx.users.map(user => user.id)).size, 40);
  for (const role of ['learner', 'tutor']) {
    assert.equal(ctx.users.filter(user => user.role === role).length, 20);
    for (const user of ctx.users.filter(user => user.role === role)) {
      assert.match(user.id, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
      assert.match(user.email, new RegExp(`^${role}(0[1-9]|1[0-9]|20)@example\\.test$`));
    }
  }
}

async function financeState(db, ctx) {
  const ids = ctx.users.map(user => user.id);
  const wallets = (await db.query(`
    SELECT fa.id,fa.owner_user_id,fa.currency,fa.status,b.balance_minor::text
    FROM public.financial_accounts fa
    JOIN public.financial_account_balances b ON b.financial_account_id=fa.id
    WHERE fa.owner_user_id=ANY($1::uuid[]) AND fa.account_type='user_available'
    ORDER BY fa.owner_user_id`, [ids])).rows;
  assert.equal(wallets.length, 40, 'Expected 40 available wallets');
  for (const wallet of wallets) {
    assert.equal(wallet.currency, 'VND');
    assert.equal(wallet.status, 'active');
    assert.equal(wallet.balance_minor, initialBalance, 'Available balance differs from initial test money');
  }
  const keys = ids.map(id => fundingKey(ctx, id));
  const transactions = (await db.query(`
    SELECT lt.id,lt.reference_id,lt.idempotency_key,lt.status,lt.transaction_type,lt.currency,
           lt.reference_type,lt.metadata,lt.description,lt.posted_at,
           count(le.id)::int AS entries,coalesce(sum(le.amount_minor),0)::text AS total,
           count(*) FILTER (WHERE fa.account_type='user_available' AND fa.owner_user_id=lt.reference_id
                            AND le.amount_minor=$2::bigint)::int AS wallet_credits,
           count(*) FILTER (WHERE fa.account_type='payment_clearing' AND fa.owner_user_id IS NULL
                            AND le.amount_minor=-$2::bigint)::int AS clearing_debits
    FROM public.ledger_transactions lt
    LEFT JOIN public.ledger_entries le ON le.transaction_id=lt.id
    LEFT JOIN public.financial_accounts fa ON fa.id=le.financial_account_id
    WHERE lt.idempotency_key=ANY($1::text[])
    GROUP BY lt.id ORDER BY lt.reference_id`, [keys, initialBalance])).rows;
  assert.equal(transactions.length, 40, 'Expected one initial funding transaction per user');
  for (const tx of transactions) {
    assert.equal(tx.status, 'posted');
    assert.equal(tx.transaction_type, 'deposit');
    assert.equal(tx.currency, 'VND');
    assert.equal(tx.reference_type, 'local_test_funding');
    assert.equal(tx.idempotency_key, fundingKey(ctx, tx.reference_id));
    assert.equal(tx.metadata.namespace, ctx.namespace);
    assert.equal(tx.metadata.environmentId, ctx.environmentId);
    assert.equal(tx.metadata.seedVersion, financeVersion);
    assert.equal(tx.metadata.testMoney, true);
    assert.equal(tx.description, testMoneyNotice);
    assert.ok(tx.posted_at);
    assert.equal(tx.entries, 2);
    assert.equal(tx.total, '0');
    assert.equal(tx.wallet_credits, 1);
    assert.equal(tx.clearing_debits, 1);
  }
  const unbalanced = (await db.query(`
    SELECT lt.id FROM public.ledger_transactions lt
    LEFT JOIN public.ledger_entries le ON le.transaction_id=lt.id
    WHERE lt.status='posted' GROUP BY lt.id
    HAVING count(le.id)<2 OR coalesce(sum(le.amount_minor),0)<>0`)).rows;
  assert.equal(unbalanced.length, 0, 'A posted transaction is unbalanced');
  const learners = new Set(ctx.users.filter(user => user.role === 'learner').map(user => user.id));
  const learnerTotal = wallets.filter(wallet => learners.has(wallet.owner_user_id))
    .reduce((sum, wallet) => sum + BigInt(wallet.balance_minor), 0n);
  const total = wallets.reduce((sum, wallet) => sum + BigInt(wallet.balance_minor), 0n);
  assert.equal(learnerTotal, 600000000n);
  assert.equal(total, 1200000000n);
  return { notice: testMoneyNotice, wallets: 40, fundingTransactions: 40, ledgerEntries: 80,
    learnerAvailable: String(learnerTotal), tutorAvailable: String(total - learnerTotal),
    totalAvailable: String(total), fundingNet: '0', seedVersion: financeVersion };
}

export async function seedFinance(ctx) {
  await checkedContext(ctx);
  assert.ok(ctx.client, 'Finance must run inside the shared fixture transaction');
  const db = ctx.client;
  // SAVEPOINT fails outside a transaction, preventing partial funding writes.
  await db.query('SAVEPOINT persistent_finance_seed');
  try {
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name, ctx.dbName);
    const marker = (await db.query('SELECT environment_id FROM local_test_control.environment')).rows;
    assert.equal(marker.length, 1);
    assert.equal(marker[0].environment_id, ctx.environmentId);
    await checkFinanceSchema(db);
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${ctx.namespace}:${financeVersion}`]);
    const existingUsers = (await db.query('SELECT id,role,email FROM public.users WHERE id=ANY($1::uuid[])',
      [ctx.users.map(user => user.id)])).rows;
    assert.equal(existingUsers.length, 40);
    for (const user of ctx.users) {
      const row = existingUsers.find(row => row.id === user.id);
      assert.equal(row?.role, user.role);
      assert.equal(row?.email, user.email);
    }
    await db.query(`INSERT INTO public.financial_accounts(account_type,currency)
      VALUES ('payment_clearing','VND') ON CONFLICT DO NOTHING`);
    const clearing = (await db.query(`SELECT id,status FROM public.financial_accounts
      WHERE account_type='payment_clearing' AND currency='VND' AND owner_user_id IS NULL FOR UPDATE`)).rows[0];
    assert.equal(clearing?.status, 'active');
    for (const user of [...ctx.users].sort((a, b) => a.id.localeCompare(b.id))) {
      await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
        VALUES ($1,'user_available','VND') ON CONFLICT DO NOTHING`, [user.id]);
      const wallet = (await db.query(`SELECT id,status FROM public.financial_accounts
        WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND' FOR UPDATE`, [user.id])).rows[0];
      assert.equal(wallet?.status, 'active');
      const transaction = await db.query(`INSERT INTO public.ledger_transactions
        (transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
        VALUES ('deposit','VND','local_test_funding',$1,$2,$3,$4::jsonb)
        ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`, [user.id, fundingKey(ctx, user.id),
        testMoneyNotice, JSON.stringify({ namespace: ctx.namespace, environmentId: ctx.environmentId,
          seedVersion: financeVersion, testMoney: true })]);
      if (transaction.rowCount) {
        const id = transaction.rows[0].id;
        await db.query(`INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
          VALUES ($1,$2,$4::bigint),($1,$3,-$4::bigint)`, [id, wallet.id, clearing.id, initialBalance]);
        await db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1", [id]);
      }
    }
    const result = await financeState(db, ctx);
    await db.query('RELEASE SAVEPOINT persistent_finance_seed');
    return result;
  } catch (error) {
    await db.query('ROLLBACK TO SAVEPOINT persistent_finance_seed');
    await db.query('RELEASE SAVEPOINT persistent_finance_seed');
    throw error;
  }
}

export async function verifyFinance(ctx) {
  await checkedContext(ctx);
  const db = pool(ctx, { runtime: true });
  try {
    const role = (await db.query('SELECT current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
    assert.equal(role.current_user, 'tnm_backend');
    assert.equal(role.rolsuper, false);
    assert.equal(role.rolbypassrls, false);
    await checkFinanceSchema(db);
    return { ...await financeState(db, ctx), verifiedAs: role.current_user,
      databaseOwnership: 'Trusted backend read role; user wallet ownership is enforced by HTTP services' };
  } finally { await db.end(); }
}
