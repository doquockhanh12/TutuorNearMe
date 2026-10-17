import fs from 'node:fs';
import pg from 'pg';
import dotenv from 'dotenv';
import assert from 'node:assert/strict';
const env=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url)));
const project='axluynjbepziayabjlnv';
assert.equal(new URL(env.SUPABASE_URL).hostname,`${project}.supabase.co`);
assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).username),`tnm_backend.${project}`);
const db=new pg.Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:10000,statement_timeout:10000});
await db.connect();
try{
  assert.equal((await db.query('select current_user as role')).rows[0].role,'tnm_backend');
  const data={at:new Date().toISOString(),projectRef:project,
    functions:(await db.query("select p.proname,pg_get_functiondef(p.oid) as definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='tnm_private' and (p.proname like 'wallet_sandbox%' or p.proname='phase12_guard_completion')")).rows,
    transactions:(await db.query('select * from public.ledger_transactions')).rows,
    entries:(await db.query('select * from public.ledger_entries')).rows,
    balances:(await db.query('select * from public.financial_account_balances')).rows};
  const target=new URL('../../../artifacts/staging-test/lesson-earnings-baseline.local.json',import.meta.url);
  assert.ok(!fs.existsSync(target),'Recovery baseline must never be overwritten');
  fs.writeFileSync(target,JSON.stringify(data,null,2));
  console.log('Restricted-role Staging recovery snapshot saved; existing posted ledger preserved');
}finally{await db.end();}
