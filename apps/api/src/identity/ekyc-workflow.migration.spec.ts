import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const readMigration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const migration = readMigration('20261023170000_regula_ekyc_provider_finalization');
const privacy = readMigration('20261007180000_database_v3_identity_privacy');
const schema = readMigration('20261006043000_tutornearme_schema');
const checks = { documentAuthenticity: true, nfc: true, documentDataConsistency: true, liveness: true, binding: true, ownership: true, noReplay: true };
const kinds = ['document_front', 'nfc_portrait', 'liveness_selfie'];
type Json = Record<string, any>;

describe('eKYC SQL workflow with existing identity integrity triggers (offline)', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    // Minimal surrounding schema; identity document/fingerprint/user validators and
    // audit immutability below are the real migrations, not substitute acceptance logic.
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private; GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,phone text,phone_confirmed_at timestamptz);
      CREATE TABLE public.users(id uuid PRIMARY KEY,auth_user_id uuid,role varchar(20),status text DEFAULT 'active',
        email text,email_verified_at timestamptz,phone_e164 text,phone_verified_at timestamptz,
        legal_name text,date_of_birth date,identity_verification_status varchar(20) NOT NULL DEFAULT 'unverified',identity_verified_at timestamptz,
        created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
        CHECK(identity_verification_status IN('unverified','pending','verified','rejected')),
        CHECK((identity_verification_status='verified')=(identity_verified_at IS NOT NULL)));
      CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN NEW.updated_at:=clock_timestamp(); RETURN NEW; END$$;`);
    await db.exec(privacy.slice(privacy.indexOf('create table public.user_identity_documents ('), privacy.indexOf('-- Move any legacy tutor')));
    await db.exec(privacy.slice(privacy.indexOf('create or replace function public.validate_user_profile_identity_v3()'), privacy.indexOf('-- =========================================================\n-- 2.')));
    await db.exec(schema.slice(schema.indexOf('create table public.audit_logs ('), schema.indexOf('-- =========================================================\n-- 12.')));
    await db.exec(schema.slice(schema.indexOf('create or replace function public.prevent_audit_log_mutation()'), schema.indexOf('-- =========================================================\n-- 13.')));
    await db.exec(readMigration('20261011150938_idv01_identity_sessions'));
    await db.exec(readMigration('20261011154226_idv01_backend_integration'));
    await db.exec(migration);
  }, 60000);
  afterAll(async () => { await db?.close(); });

  async function actor(role = 'learner') {
    const id = randomUUID();
    await db.query('INSERT INTO auth.users(id) VALUES($1)', [id]);
    await db.query('INSERT INTO public.users(id,auth_user_id,role) VALUES($1,$1,$2)', [id, role]);
    return id;
  }
  async function call(actorId: string, name: string, args: unknown[] = []) {
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [actorId]);
    const params = [actorId, ...args];
    return (await db.query<{ result: any }>(`SELECT tnm_private.${name}(${params.map((_, i) => `$${i + 1}`).join(',')}) AS result`, params)).rows[0].result;
  }
  async function start(id: string, op = randomUUID(), restart = false) { return call(id, 'ekyc_start', [op, restart, 'offline-test']); }
  async function capture(id: string, verificationId: string, phase: string, tx = randomUUID()) {
    await call(id, 'ekyc_capture_start', [verificationId, phase]);
    await call(id, 'ekyc_bind_transaction', [verificationId, phase, tx]);
    await call(id, 'ekyc_capture_complete', [verificationId, phase, tx]);
    return tx;
  }
  async function prepared(id?: string) {
    id ??= await actor();
    const session = await start(id);
    const document = await capture(id, session.verificationId, 'document');
    const face = await capture(id, session.verificationId, 'face');
    const lease = await call(id, 'ekyc_submission_begin', [session.verificationId, document, face]);
    return { id, session: session.verificationId as string, document, face, lease: lease.leaseToken as string };
  }
  function payload(session: string, score: number, hash = randomUUID().replaceAll('-', '').repeat(2)): Json {
    const evidence = kinds.map((kind, i) => ({ kind, storageKey: `${session}/${kind}-${String(i + 1).repeat(64)}.bin`, sha256: String(i + 1).repeat(64),
      mimeType: 'image/jpeg', sizeBytes: 80, keyVersion: 1, retentionUntil: new Date(Date.now() + 29 * 86400000).toISOString() }));
    return { decision: score >= 90 ? 'AUTO_APPROVED' : score >= 75 ? 'MANUAL_REVIEW_REQUIRED' : 'RETRY_REQUIRED',
      similarityPercent: score, policyVersion: 1, checks, evidenceDigest: hash,
      document: { numberCiphertextHex: 'ab'.repeat(44), numberHashHex: hash, numberLast4: '1234',
        legalName: 'Offline Test', dateOfBirth: '1990-01-01', ...evidence[0] }, evidence };
  }
  async function finalize(p: Awaited<ReturnType<typeof prepared>>, score: number, data = payload(p.session, score)) {
    return call(p.id, 'ekyc_finalize', [p.session, p.lease, JSON.stringify(data), 'offline-finalize']);
  }
  async function manual() { const p = await prepared(); await finalize(p, 82); return p; }
  async function claim(admin: string, op = randomUUID()) { return call(admin, 'ekyc_review_claim', [op, 'offline-claim']); }
  async function decide(admin: string, assignmentId: string, decision = 'approve', reviewed = true, op = randomUUID(), reason = 'Evidence fully compared') {
    return call(admin, 'ekyc_review_decide', [op, decision, reason, reviewed, 'offline-review', assignmentId]);
  }
  async function seen(admin: string, assignmentId: string) {
    for (const kind of kinds) await call(admin, 'ekyc_review_seen', [kind, assignmentId]);
  }

  it('executes the migration and grants only checked RPCs to the backend', async () => {
    const tables = await db.query<{ name: string; allowed: boolean; rls: boolean }>(`SELECT relname AS name,
      has_table_privilege('tnm_backend',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS allowed,
      relrowsecurity AND relforcerowsecurity AS rls FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='tnm_private' AND c.relkind='r'`);
    expect(tables.rows).toHaveLength(8);
    expect(tables.rows.every(row => !row.allowed && row.rls)).toBe(true);
    expect((await db.query(`SELECT has_function_privilege('tnm_backend','tnm_private.complete_regula_ekyc(uuid,uuid,uuid,uuid,text)','EXECUTE') AS allowed`)).rows).toEqual([{ allowed: false }]);
    expect((await db.query(`SELECT has_any_column_privilege('tnm_backend','public.identity_verification_sessions','INSERT') OR
      has_any_column_privilege('tnm_backend','public.identity_verification_sessions','UPDATE') AS allowed`)).rows).toEqual([{ allowed: false }]);
    const id = await actor();
    await db.exec('SET ROLE tnm_backend');
    try { expect((await start(id)).status).toBe('in_progress'); }
    finally { await db.exec('RESET ROLE'); }
  });
  it('rejects actor mismatch, non-admin and SuperAdmin; expires and replaces sessions with fresh challenges', async () => {
    const id = await actor();
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [randomUUID()]);
    await expect(db.query('SELECT tnm_private.ekyc_status($1)', [id])).rejects.toMatchObject({ code: 'TF002' });
    for (const forbidden of [id, await actor('super_admin')]) await expect(claim(forbidden)).rejects.toMatchObject({ code: 'TF002' });
    const first = await start(id);
    const challenge = await call(id, 'ekyc_challenge');
    const next = await start(id, randomUUID(), true);
    expect(next.verificationId).not.toBe(first.verificationId);
    expect((await call(id, 'ekyc_challenge')).challengeNonce).not.toBe(challenge.challengeNonce);
    expect((await db.query('SELECT status FROM tnm_private.ekyc_cases WHERE session_id=$1', [first.verificationId])).rows).toEqual([{ status: 'cancelled' }]);
  });
  it('requires intent and completed document; prevents cross-user, cross-phase and replacement transaction references', async () => {
    const id = await actor(); const other = await actor();
    const s = await start(id); const t = await start(other); const tx = randomUUID();
    await expect(call(id, 'ekyc_bind_transaction', [s.verificationId, 'document', tx])).rejects.toMatchObject({ code: 'TF004' });
    await call(id, 'ekyc_capture_start', [s.verificationId, 'document']);
    expect(await call(id, 'ekyc_capture_read', [s.verificationId, 'document', tx])).toHaveProperty('challengeNonce');
    await expect(call(id, 'ekyc_capture_complete', [s.verificationId, 'document', tx])).rejects.toMatchObject({ code: 'TF004' });
    await call(id, 'ekyc_bind_transaction', [s.verificationId, 'document', tx]);
    await expect(call(id, 'ekyc_capture_start', [s.verificationId, 'face'])).rejects.toMatchObject({ code: 'TF004' });
    await call(id, 'ekyc_capture_complete', [s.verificationId, 'document', tx]);
    await expect(call(id, 'ekyc_bind_transaction', [s.verificationId, 'document', randomUUID()])).rejects.toMatchObject({ code: 'TF004' });
    await call(other, 'ekyc_capture_start', [t.verificationId, 'document']);
    await expect(call(other, 'ekyc_bind_transaction', [t.verificationId, 'document', tx])).rejects.toMatchObject({ code: 'TF004' });
    await expect(call(other, 'ekyc_capture_read', [t.verificationId, 'document', tx])).rejects.toMatchObject({ code: 'TF004' });
    await expect(call(other, 'ekyc_capture_start', [s.verificationId, 'document'])).rejects.toMatchObject({ code: 'TF003' });
    await call(id, 'ekyc_capture_start', [s.verificationId, 'face']);
    await expect(call(id, 'ekyc_bind_transaction', [s.verificationId, 'face', tx])).rejects.toMatchObject({ code: 'TF004' });
    const status = await call(id, 'ekyc_status');
    expect(status.session).toMatchObject({ docTransactionId: tx, documentCompleted: true, faceCompleted: false });
    expect(status.session).not.toHaveProperty('challengeNonce');
  });
  it.each([[74.99, 'retry_required'], [75, 'pending_review'], [89.99, 'pending_review'], [90, 'verified']])('rechecks score %s => %s and persists encrypted identity before verification', async (score, status) => {
    const p = await prepared(); const result = await finalize(p, score as number);
    expect(result.status).toBe(status);
    const doc = (await db.query<Json>('SELECT d.*,u.identity_verification_status AS user_status FROM public.user_identity_documents d JOIN public.users u ON u.id=d.user_id WHERE d.user_id=$1', [p.id])).rows[0];
    expect(doc.document_number_ciphertext).toBeTruthy(); expect(doc.document_number_hash).toBeTruthy();
    expect(doc.user_status).toBe(status === 'verified' ? 'verified' : status === 'pending_review' ? 'pending' : 'rejected');
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.ekyc_review_evidence WHERE session_id=$1', [p.session])).rows).toEqual([{ n: 3 }]);
    expect((await db.query('SELECT count(*)::int AS n FROM public.audit_logs WHERE entity_id=$1 AND action=\'ekyc.provider.decision\'', [p.session])).rows).toEqual([{ n: 1 }]);
    expect(await finalize(p, score as number)).toEqual(result);
    expect((await call(p.id, 'ekyc_submission_begin', [p.session, p.document, p.face])).result).toEqual(result);
    if (status === 'retry_required') await expect(start(p.id)).rejects.toMatchObject({ code: 'TF009' });
  });
  it('denies NFC/liveness/policy spoofing and stale leases without changing identity', async () => {
    const p = await prepared();
    for (const invalid of [{ input: { ...payload(p.session, 99), checks: { ...checks, nfc: false } }, code: '22023' },
      { input: { ...payload(p.session, 99), checks: { ...checks, liveness: false } }, code: '22023' },
      { input: { ...payload(p.session, 99), policyVersion: 2 }, code: '22023' },
      { input: { ...payload(p.session, 99), evidence: payload(p.session, 99).evidence.map((e: Json) => ({ ...e, storageKey: `${randomUUID()}/${e.kind}-${e.sha256}.bin` })) }, code: '23514' },
      { input: { ...payload(p.session, 82), decision: 'AUTO_APPROVED' }, code: 'TF004' }]) {
      await expect(finalize(p, 99, invalid.input)).rejects.toMatchObject({ code: invalid.code });
    }
    await expect(call(p.id, 'ekyc_finalize', [p.session, randomUUID(), JSON.stringify(payload(p.session, 99)), 'test'])).rejects.toMatchObject({ code: 'TF004' });
    await call(p.id, 'ekyc_submission_release', [p.session, randomUUID()]);
    expect((await call(p.id, 'ekyc_status')).verificationStatus).toBe('processing');
    await call(p.id, 'ekyc_submission_release', [p.session, p.lease]);
    expect((await call(p.id, 'ekyc_status')).verificationStatus).toBe('in_progress');
    expect((await db.query('SELECT count(*)::int AS n FROM public.user_identity_documents WHERE user_id=$1', [p.id])).rows).toEqual([{ n: 0 }]);
  });
  it('rolls back verified document, fingerprint, evidence and account when the atomic audit insert fails', async () => {
    const p = await prepared();
    await db.exec(`CREATE FUNCTION public.test_ekyc_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
      IF NEW.action='ekyc.provider.decision' THEN RAISE EXCEPTION 'offline audit failure'; END IF; RETURN NEW; END$$;
      CREATE TRIGGER test_ekyc_audit_fail BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.test_ekyc_audit_fail();`);
    try { await expect(finalize(p, 99)).rejects.toThrow('offline audit failure'); }
    finally { await db.exec('DROP TRIGGER test_ekyc_audit_fail ON public.audit_logs; DROP FUNCTION public.test_ekyc_audit_fail()'); }
    expect((await db.query('SELECT identity_verification_status FROM public.users WHERE id=$1', [p.id])).rows).toEqual([{ identity_verification_status: 'unverified' }]);
    expect((await db.query('SELECT count(*)::int AS n FROM public.user_identity_documents WHERE user_id=$1', [p.id])).rows).toEqual([{ n: 0 }]);
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.ekyc_review_evidence WHERE session_id=$1', [p.session])).rows).toEqual([{ n: 0 }]);
    expect((await call(p.id, 'ekyc_status')).verificationStatus).toBe('processing');
  });
  it('uses blind FIFO claim, requires all server-viewed evidence and preserves immutable decisions/audit', async () => {
    // Earlier boundary tests also create pending cases: claim order is asserted against SQL queue order.
    await manual(); const admin = await actor('admin'); const other = await actor('admin');
    const first = (await db.query<{ session_id: string }>("SELECT session_id FROM tnm_private.ekyc_cases WHERE status='pending_review' ORDER BY submitted_at,session_id LIMIT 1")).rows[0].session_id;
    const op = randomUUID(); const assignment = await claim(admin, op);
    expect(assignment.verificationId).toBe(first);
    expect(await claim(admin, op)).toEqual(assignment);
    const second = await claim(other);
    expect(second.assignmentId).not.toBe(assignment.assignmentId);
    await expect(call(other, 'ekyc_review_evidence', ['document_front', assignment.assignmentId])).rejects.toMatchObject({ code: 'TF003' });
    await expect(decide(admin, assignment.assignmentId)).rejects.toMatchObject({ code: 'TF004' });
    await seen(admin, assignment.assignmentId);
    const decisionOp = randomUUID(); const approved = await decide(admin, assignment.assignmentId, 'approve', true, decisionOp);
    expect(approved).toMatchObject({ status: 'verified', decision: 'MANUAL_APPROVED', assignmentId: assignment.assignmentId });
    expect(await decide(admin, assignment.assignmentId, 'approve', true, decisionOp)).toEqual(approved);
    await expect(decide(admin, second.assignmentId, 'approve', true, decisionOp)).rejects.toMatchObject({ code: 'TF004' });
    await expect(decide(other, assignment.assignmentId)).rejects.toMatchObject({ code: 'TF004' });
    await expect(db.query('UPDATE tnm_private.ekyc_decisions SET reason=\'tamper\' WHERE assignment_id=$1', [assignment.assignmentId])).rejects.toMatchObject({ code: 'TF004' });
    await expect(db.query('DELETE FROM public.audit_logs WHERE entity_id=$1', [assignment.verificationId])).rejects.toThrow('append-only');
    await expect(db.query('UPDATE tnm_private.ekyc_review_evidence SET sha256=$1 WHERE session_id=$2', ['f'.repeat(64), assignment.verificationId])).rejects.toMatchObject({ code: 'TF004' });
    const audit = (await db.query<Json>('SELECT metadata FROM public.audit_logs WHERE entity_id=$1 AND action=\'ekyc.review.decision\'', [assignment.verificationId])).rows[0].metadata;
    expect(audit).toMatchObject({ actor_role: 'admin', admin_assignment_id: assignment.assignmentId, decision: 'MANUAL_APPROVED', reason: 'Evidence fully compared' });
    expect(JSON.stringify(audit)).not.toContain('storageKey');
  });
  it('audits expired leases, reassigns safely and never uses an old claim receipt for another case', async () => {
    await manual(); const admin = await actor('admin'); const other = await actor('admin');
    const op = randomUUID(); const assignment = await claim(admin, op);
    // Advancing fixture timestamps avoids waiting fifteen minutes; metadata/audit remain real SQL.
    await db.query("UPDATE tnm_private.ekyc_review_assignments SET assigned_at=clock_timestamp()-interval '20 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1", [assignment.assignmentId]);
    expect(await call(admin, 'ekyc_review_current')).toBeNull();
    await expect(claim(admin, op)).rejects.toMatchObject({ code: 'TF004' });
    await expect(decide(admin, assignment.assignmentId)).rejects.toMatchObject({ code: 'TF004' });
    const reassigned = await claim(other);
    expect(reassigned.verificationId).toBe(assignment.verificationId);
    expect(reassigned.assignmentId).not.toBe(assignment.assignmentId);
    expect((await db.query('SELECT count(*)::int AS n FROM public.audit_logs WHERE action=\'ekyc.review.lease_expired\' AND entity_id=$1', [assignment.verificationId])).rows).toEqual([{ n: 1 }]);
    await expect(decide(other, reassigned.assignmentId, 'reject', false, randomUUID(), '  too short  ')).rejects.toMatchObject({ code: '22023' });
    expect(await decide(other, reassigned.assignmentId, 'reject', false)).toMatchObject({ status: 'rejected', decision: 'MANUAL_REJECTED' });
  });
  it('denies pending review restart and preserves lifetime identity fingerprint ownership', async () => {
    const p = await manual();
    await expect(start(p.id, randomUUID(), true)).rejects.toMatchObject({ code: 'TF004' });
    const q = await prepared();
    const hash = (await db.query<{ hash: string }>("SELECT encode(document_number_hash,'hex') AS hash FROM public.user_identity_documents WHERE user_id=$1", [p.id])).rows[0].hash;
    await expect(finalize(q, 99, payload(q.session, 99, hash))).rejects.toThrow('fingerprint is already registered');
    expect((await call(q.id, 'ekyc_status')).status).toBe('unverified');
  });
  it('limits fresh sessions and refuses to revive closed start receipts', async () => {
    const id = await actor(); const originalOp = randomUUID();
    await start(id, originalOp);
    await start(id, randomUUID(), true);
    await start(id, randomUUID(), true);
    await expect(start(id, randomUUID(), true)).rejects.toMatchObject({ code: 'TF009' });
    await expect(start(id, originalOp)).rejects.toMatchObject({ code: 'TF004' });
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.ekyc_cases WHERE user_id=$1', [id])).rows).toEqual([{ n: 3 }]);
  });
  it('preserves legacy submitted history but starts fresh instead of adopting untrusted completion', async () => {
    const id = await actor();
    const old = (await db.query<{ id: string }>("INSERT INTO public.identity_verification_sessions(user_id,status,current_step) VALUES($1,'submitted','finish') RETURNING id", [id])).rows[0].id;
    const next = await start(id);
    expect(next.verificationId).not.toBe(old); expect(next.documentCompleted).toBe(false); expect(next.faceCompleted).toBe(false);
    expect((await db.query('SELECT status FROM public.identity_verification_sessions WHERE id=$1', [old])).rows).toEqual([{ status: 'cancelled' }]);
    expect((await db.query('SELECT count(*)::int AS n FROM public.audit_logs WHERE entity_id=$1 AND action=\'ekyc.session.closed\'', [old])).rows).toEqual([{ n: 1 }]);
    expect((await call(id, 'ekyc_status')).status).toBe('unverified');
  });
  it('reclaims an expired processing lease, blocks its old worker, and rejects expired evidence', async () => {
    const p = await prepared();
    await db.query("UPDATE tnm_private.ekyc_cases SET processing_until=clock_timestamp()-interval '1 second' WHERE session_id=$1", [p.session]);
    const next = await call(p.id, 'ekyc_submission_begin', [p.session, p.document, p.face]);
    expect(next.leaseToken).not.toBe(p.lease);
    await expect(finalize(p, 99)).rejects.toMatchObject({ code: 'TF004' });
    const data = payload(p.session, 99);
    data.evidence[0].retentionUntil = '2000-01-01T00:00:00Z';
    await expect(finalize({ ...p, lease: next.leaseToken }, 99, data)).rejects.toMatchObject({ code: '22023' });
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.ekyc_review_evidence WHERE session_id=$1', [p.session])).rows).toEqual([{ n: 0 }]);
  });
  it('bounds retention work, keeps proof immutable, and marks purges with one atomic audit receipt', async () => {
    await expect(db.query('SELECT tnm_private.ekyc_retention_due(21)')).rejects.toMatchObject({ code: '22023' });
    const active = await prepared(); const activeData = payload(active.session, 99);
    await finalize(active, 99, activeData);
    await expect(db.query('SELECT tnm_private.ekyc_retention_purged($1,$2,$3,$4)',
      [active.session, 'document_front', activeData.evidence[0].storageKey, 'active-retention'])).rejects.toMatchObject({ code: 'TF004' });
    // Expiry is real clock time: no trigger is disabled to manufacture mutable proof.
    for (let i = 0; i < 7; i++) {
      const p = await prepared(); const data = payload(p.session, 99);
      for (const evidence of data.evidence) evidence.retentionUntil = new Date(Date.now() + 200).toISOString();
      await finalize(p, 99, data);
    }
    await db.exec('SELECT pg_sleep(0.25)');
    await db.exec('SET ROLE tnm_backend');
    let due: Json[];
    try { due = (await db.query<{ result: Json[] }>('SELECT tnm_private.ekyc_retention_due(20) AS result')).rows[0].result; }
    finally { await db.exec('RESET ROLE'); }
    expect(due).toHaveLength(20);
    const first = due[0];
    await expect(db.query('SELECT tnm_private.ekyc_retention_purged($1,$2,$3,$4)',
      [first.verificationId, first.kind, 'wrong-key.bin', 'wrong-key'])).rejects.toMatchObject({ code: 'TF003' });
    const args = [first.verificationId, first.kind, first.storageKey, 'purge-after-storage-delete'];
    const query = 'SELECT tnm_private.ekyc_retention_purged($1,$2,$3,$4) AS result';
    const before = (await db.query<Json>('SELECT * FROM tnm_private.ekyc_review_evidence WHERE session_id=$1 AND kind=$2', args.slice(0, 2))).rows[0];
    const result = (await db.query<Json>(query, args)).rows[0].result;
    expect(result).toMatchObject({ purged: true });
    expect((await db.query<Json>(query, args)).rows[0].result).toEqual(result);
    const after = (await db.query<Json>('SELECT * FROM tnm_private.ekyc_review_evidence WHERE session_id=$1 AND kind=$2', args.slice(0, 2))).rows[0];
    expect(after).toEqual({ ...before, purged_at: expect.any(Date) });
    expect((await db.query('SELECT count(*)::int AS n FROM public.audit_logs WHERE action=\'ekyc.evidence.purged\' AND entity_id=$1', [first.verificationId])).rows).toEqual([{ n: 1 }]);
    expect((await db.query<Json>('SELECT tnm_private.ekyc_retention_due(20) AS result')).rows[0].result).not.toContainEqual(first);
    await expect(db.query('UPDATE tnm_private.ekyc_review_evidence SET purged_at=NULL WHERE session_id=$1 AND kind=$2', args.slice(0, 2))).rejects.toMatchObject({ code: 'TF004' });
    const privileges = (await db.query<{ allowed: boolean }>(`SELECT has_function_privilege(oid,
      'tnm_private.ekyc_retention_due(integer)','EXECUTE') AS allowed FROM pg_roles WHERE rolname IN('anon','authenticated','service_role')`)).rows;
    expect(privileges.every(row => !row.allowed)).toBe(true);
    expect((await db.query('SELECT count(*)::int AS n FROM public.user_identity_documents WHERE user_id=$1 AND verification_status=\'verified\'', [first.ownerId])).rows).toEqual([{ n: 1 }]);
  });
  it('reconciles only expired unreferenced ciphertext in the dedicated bucket, with idempotent audit', async () => {
    expect((await db.query<Json>('SELECT tnm_private.ekyc_orphan_evidence_due(20) AS result')).rows[0].result).toEqual([]);
    await db.exec('CREATE SCHEMA storage; CREATE TABLE storage.objects(bucket_id text,name text,created_at timestamptz)');
    const p = await prepared(); const hash = 'e'.repeat(64); const path = `${p.session}/nfc_portrait-${hash}.bin`;
    await db.query("UPDATE public.identity_verification_sessions SET created_at=clock_timestamp()-interval '32 days',expires_at=clock_timestamp()-interval '31 days' WHERE id=$1", [p.session]);
    await db.query("UPDATE tnm_private.ekyc_cases SET created_at=clock_timestamp()-interval '32 days' WHERE session_id=$1", [p.session]);
    await db.query("INSERT INTO storage.objects VALUES('identity-evidence-private',$1,clock_timestamp()-interval '31 days'),('other-private-bucket',$1,clock_timestamp()-interval '31 days'),('identity-evidence-private','unrelated/file.bin',clock_timestamp()-interval '31 days')", [path]);
    await db.exec('SET ROLE tnm_backend');
    try {
      const result = (await db.query<Json>('SELECT tnm_private.ekyc_orphan_evidence_due(20) AS result')).rows[0].result;
      expect(result).toEqual([expect.objectContaining({ verificationId: p.session, kind: 'nfc_portrait', sha256: hash, storageKey: path })]);
      await expect(db.query('SELECT * FROM storage.objects')).rejects.toMatchObject({ code: '42501' });
      await expect(db.query('SELECT tnm_private.ekyc_orphan_evidence_purged($1,$2,$3)', [p.session, 'nfc_portrait', path])).rejects.toMatchObject({ code: 'TF004' });
    } finally { await db.exec('RESET ROLE'); }
    await db.query("DELETE FROM storage.objects WHERE bucket_id='identity-evidence-private' AND name=$1", [path]);
    for (let i = 0; i < 2; i++) await db.query('SELECT tnm_private.ekyc_orphan_evidence_purged($1,$2,$3)', [p.session, 'nfc_portrait', path]);
    expect((await db.query('SELECT count(*)::int AS n FROM public.audit_logs WHERE action=\'ekyc.evidence.orphan_purged\' AND entity_id=$1', [p.session])).rows).toEqual([{ n: 1 }]);
    expect((await db.query<Json>('SELECT tnm_private.ekyc_orphan_evidence_due(20) AS result')).rows[0].result).toEqual([]);
    expect((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM storage.objects')).rows[0].n).toBe(2);
  });
});
