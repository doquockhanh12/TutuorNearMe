import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { type INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import http from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccountSessionService } from '../auth/account-session.service.js';
import { AuthScopeMiddleware } from '../auth/auth-scope.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PostSettlementSupportModule } from './post-settlement-support.module.js';

const migration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQ0bD5DwACRAF4aig0hQAAAABJRU5ErkJggg==', 'base64');
const otherPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNg4eD5DwABRAEYuHFMvwAAAABJRU5ErkJggg==', 'base64');
const principal = (role: 'learner' | 'tutor' | 'admin', limited = role !== 'admin') => ({
  accountId: randomUUID(), authUserId: randomUUID(), sessionId: randomUUID(), context: randomUUID(),
  grantId: randomUUID(), role, accessScope: limited ? 'limited' : 'business', loginMethod: 'email_password',
  credentialRevision: '1', grantRevision: '1', expiresAt: Math.floor(Date.now() / 1000) + 600,
});

describe('post-settlement support HTTP and private SQL', () => {
  const db = new PGlite();
  let app: INestApplication;
  const owner = principal('learner'), counterparty = principal('tutor'), admin = principal('admin'), stranger = principal('learner');
  const reviewer = principal('admin');
  const sameSubject = { ...principal('admin'), authUserId: admin.authUserId };
  const actors = [owner, counterparty, admin, reviewer, sameSubject, stranger];
  const [posted, unposted, legacy, tutorProfile, ledger, pendingLedger] = Array.from({ length: 6 }, randomUUID);
  const [learnerWallet, tutorWallet, fixtureFunding] = Array.from({ length: 3 }, randomUUID);
  const support = '/api/post-settlement-support', queue = '/api/admin/post-settlement-support';
  const as = (req: ReturnType<ReturnType<typeof http>['get']>, actor: typeof owner) => req
    .set('Authorization', `Bearer ${actor.sessionId}`).set('X-Account-Id', actor.accountId).set('X-Account-Context', actor.context);
  const submit = (actor: typeof owner, requestId: string, operationId = randomUUID(), content = 'Please review this issue after class settlement.') =>
    as(http(app.getHttpServer()).post(support), actor).send({ requestId, operationId, content });
  const upload = (actor: typeof owner, id: string, operationId: string, image = png) =>
    as(http(app.getHttpServer()).post(`${support}/${id}/evidence?operationId=${operationId}`), actor)
      .attach('file', image, { filename: 'statement.png', contentType: 'image/png' });

  beforeAll(async () => {
    // Host Auth and pre-existing ledger/legacy-finality tables are fixture boundaries.
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text NOT NULL,status text NOT NULL DEFAULT 'active');
      GRANT SELECT,UPDATE ON public.users TO tnm_backend;
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES public.users(id));
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid);
      CREATE TABLE public.ledger_transactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),status text NOT NULL DEFAULT 'pending',
        posted_at timestamptz,transaction_type text NOT NULL,reference_type text,reference_id uuid,idempotency_key text UNIQUE,
        currency char(3) NOT NULL DEFAULT 'VND',description text,metadata jsonb NOT NULL DEFAULT '{}',created_at timestamptz DEFAULT now());
      CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,owner_user_id uuid REFERENCES public.users(id),
        account_type text NOT NULL,currency char(3) NOT NULL DEFAULT 'VND',status text NOT NULL DEFAULT 'active');
      CREATE TABLE public.ledger_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),transaction_id uuid REFERENCES public.ledger_transactions(id),
        financial_account_id uuid REFERENCES public.financial_accounts(id),amount_minor bigint NOT NULL,fraction_hundredths smallint NOT NULL DEFAULT 0,
        amount_exact numeric GENERATED ALWAYS AS (amount_minor::numeric + fraction_hundredths::numeric / 100) STORED);
      CREATE TABLE tnm_private.class_financial_settlements(request_id uuid PRIMARY KEY,ledger_transaction_id uuid);
      CREATE TABLE tnm_private.legacy_fixture(request_id uuid PRIMARY KEY);
      CREATE TABLE tnm_private.host_session_fixture(session_id uuid PRIMARY KEY,account_id uuid,auth_user_id uuid,
        role text,grant_id uuid,method text,context_id uuid,credential_revision text,grant_revision text,expires_at timestamptz);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid)
      RETURNS SETOF tnm_private.host_session_fixture
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT s.* FROM tnm_private.host_session_fixture s JOIN public.users u ON u.id=s.account_id
        WHERE s.session_id=p_session AND u.status='active' AND s.expires_at>clock_timestamp()
      $$;
      CREATE FUNCTION tnm_private.auth_v5_legacy_class_posted(p_request uuid,p_now timestamptz)
      RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM tnm_private.legacy_fixture WHERE request_id=p_request) $$;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend,authenticated;
      GRANT EXECUTE ON FUNCTION tnm_private.auth_v5_session_lookup(uuid) TO tnm_backend;
    `);
    const immutable = migration('20261127191633_class_financial_closeout_marker.sql')
      .match(/CREATE FUNCTION tnm_private\.guard_class_financial_closeout_immutable\(\)[\s\S]*?END \$\$;/)?.[0];
    const adminReady = migration('20261017130000_admin_operations_review.sql')
      .match(/CREATE FUNCTION tnm_private\.admin_actor_ready\(\)[\s\S]*?\$\$;/)?.[0];
    const posting = migration('20261127092623_exact_vnd_ledger.sql')
      .match(/CREATE OR REPLACE FUNCTION public\.guard_ledger_transaction_posting\(\)[\s\S]*?\$function\$;/)?.[0];
    const postingEntry = migration('20261007085702_database_v1_hardening.sql')
      .match(/create or replace function public\.guard_ledger_entry_mutation\(\)[\s\S]*?\$\$;/i)?.[0];
    if (!immutable || !adminReady || !posting || !postingEntry) throw new Error('Database dependencies were not found');
    await db.exec(`${immutable}\n${adminReady}`);
    await db.exec(migration('20261129126000_post_settlement_support.sql'));
    await db.exec(migration('20261129134000_post_settlement_legal_instructions.sql'));
    for (const a of actors) {
      await db.query('INSERT INTO public.users(id,role) VALUES($1,$2)', [a.accountId, a.role]);
      await db.query(`INSERT INTO tnm_private.host_session_fixture VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,to_timestamp($10))`,
        [a.sessionId,a.accountId,a.authUserId,a.role,a.grantId,a.loginMethod,a.context,a.credentialRevision,a.grantRevision,a.expiresAt]);
    }
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)', [tutorProfile, counterparty.accountId]);
    for (const id of [posted, unposted, legacy]) {
      await db.query('INSERT INTO public.tutoring_requests VALUES($1,$2,$3)', [id, owner.accountId, tutorProfile]);
    }
    await db.query('INSERT INTO tnm_private.legacy_fixture VALUES($1)', [legacy]);
    for (const [id, transactionId, status] of [[posted, ledger, 'posted'], [unposted, pendingLedger, 'draft']]) {
      await db.query(`INSERT INTO public.ledger_transactions(id,status,posted_at,transaction_type,reference_type,reference_id,idempotency_key)
        VALUES($1,$2,clock_timestamp(),'class_settlement','class_financial_closeout',$3::uuid,'class-closeout-v1:'||$3::uuid::text)`, [transactionId, status, id]);
      await db.query('INSERT INTO tnm_private.class_financial_settlements VALUES($1,$2)', [id, transactionId]);
    }
    await db.exec(`${posting}\n${postingEntry}
      CREATE TRIGGER ledger_posting BEFORE INSERT OR UPDATE OR DELETE ON public.ledger_transactions
      FOR EACH ROW EXECUTE FUNCTION public.guard_ledger_transaction_posting();
      CREATE TRIGGER ledger_entries_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.ledger_entries
      FOR EACH ROW EXECUTE FUNCTION public.guard_ledger_entry_mutation();`);
    await db.query(`INSERT INTO public.financial_accounts(id,owner_user_id,account_type)
      VALUES($1,$2,'user_available'),($3,$4,'user_available'),($5,NULL,'fixture_funding')`,
      [learnerWallet, owner.accountId, tutorWallet, counterparty.accountId, fixtureFunding]);
    const opening = randomUUID();
    await db.query("INSERT INTO public.ledger_transactions(id,transaction_type,idempotency_key) VALUES($1,'deposit',$1::uuid::text)", [opening]);
    await db.query(`INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
      VALUES($1,$2,-100000),($1,$3,100000)`, [opening, fixtureFunding, learnerWallet]);
    await db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1", [opening]);

    const module = await Test.createTestingModule({ imports: [PrismaModule, PostSettlementSupportModule] })
      .overrideProvider(PrismaService).useValue({ $transaction: <T>(work: (tx: object) => Promise<T>) => db.transaction(async tx => {
        await tx.exec('SET LOCAL ROLE tnm_backend');
        const query = async (chunks: TemplateStringsArray, ...parameters: unknown[]) => {
          const sql = chunks.reduce((text, chunk, index) => text + (index ? `$${index}` : '') + chunk, '');
          return (await tx.query(sql, parameters)).rows;
        };
        return work({ $queryRaw: query, $executeRaw: query });
      }) }).compile();
    app = module.createNestApplication({ logger: false });
    const sessions = { async authenticate(token: string, expected?: { accountId: string; context: string }) {
      const actor = actors.find(a => a.sessionId === token && a.accountId === expected?.accountId && a.context === expected?.context);
      if (!actor) throw new UnauthorizedException();
      return actor;
    } };
    const middleware = new AuthScopeMiddleware();
    const reflector = new Reflector();
    app.use(middleware.use.bind(middleware));
    app.setGlobalPrefix('api');
    app.useGlobalGuards(new SupabaseAuthGuard(reflector, new ConfigService(), sessions as AccountSessionService), new RolesGuard(reflector));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterAll(async () => { await app?.close(); await db.close(); });

  it('acknowledges a limited-session owner, isolates the request and leaves the posted ledger unchanged on retries', async () => {
    const ledgerBefore = await db.query('SELECT * FROM public.ledger_transactions ORDER BY id');
    const operationId = randomUUID();
    await http(app.getHttpServer()).get(support).expect(401);
    await submit(stranger, posted).expect(404);
    await submit(owner, unposted).expect(409).expect(({ body }) => expect(body.code).toBe('SUPPORT_SETTLEMENT_REQUIRED'));
    await submit(admin, posted).expect(403);
    const original = (await submit(owner, posted, operationId).expect(201)).body;
    expect(original).toMatchObject({ requestId: posted, status: 'received', receivedAt: expect.any(String) });
    expect((await submit(owner, posted, operationId).expect(201)).body).toEqual(original);
    await submit(owner, posted, operationId, 'Changed statement').expect(409);

    const casePath = `${support}/${original.id}`;
    await as(http(app.getHttpServer()).get(casePath), counterparty).expect(404);
    await as(http(app.getHttpServer()).get(`${queue}/${original.id}`), counterparty).expect(403);
    await as(http(app.getHttpServer()).get(support), counterparty).expect(200).expect(({ body }) => expect(body.data).toEqual([]));
    const evidenceOperation = randomUUID();
    await upload(owner, original.id, randomUUID(), Buffer.from('not png')).expect(400);
    await upload(counterparty, original.id, evidenceOperation).expect(404);
    const evidence = (await upload(owner, original.id, evidenceOperation).expect(201)).body;
    expect(evidence).toMatchObject({ sizeBytes: png.length, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect((await upload(owner, original.id, evidenceOperation).expect(201)).body).toEqual(evidence);
    await upload(owner, original.id, evidenceOperation, otherPng).expect(409);
    await as(http(app.getHttpServer()).get(casePath), owner).expect(200).expect('Cache-Control', 'private, no-store')
      .expect(({ body }) => expect(body.evidence).toEqual([evidence]));
    await as(http(app.getHttpServer()).get(`${queue}/${original.id}`), admin).expect(200)
      .expect(({ body }) => expect(body.evidence).toEqual([evidence]));
    const downloadPath = `${casePath}/evidence/${evidence.id}`;
    await as(http(app.getHttpServer()).get(downloadPath), counterparty).expect(404);
    for (const [prefix, actor] of [[support, owner], [queue, admin]] as const) {
      await as(http(app.getHttpServer()).get(`${prefix}/${original.id}/evidence/${evidence.id}`), actor)
        .expect(200).expect('Content-Type', /image\/png/).expect('Content-Disposition', /attachment/)
        .expect('X-Content-Type-Options', 'nosniff').expect(({ body }) => expect(body).toEqual(png));
    }
    const tutorCase = (await submit(counterparty, legacy).expect(201)).body;
    const tutorFile = (await upload(counterparty, tutorCase.id, randomUUID()).expect(201)).body;
    const tutorPath = `${support}/${tutorCase.id}`;
    await as(http(app.getHttpServer()).get(tutorPath), counterparty).expect(200)
      .expect(({ body }) => expect(body.evidence).toEqual([tutorFile]));
    const tutorDownload = `${tutorPath}/evidence/${tutorFile.id}`;
    await as(http(app.getHttpServer()).get(tutorDownload), counterparty).expect(200)
      .expect(({ body }) => expect(body).toEqual(png));
    await as(http(app.getHttpServer()).get(tutorDownload), owner).expect(404);
    expect((await db.query('SELECT * FROM public.ledger_transactions ORDER BY id')).rows).toEqual(ledgerBefore.rows);
    expect((await db.query('SELECT count(*)::int AS total FROM tnm_private.post_settlement_support_cases')).rows).toEqual([{ total: 2 }]);
    expect((await db.query('SELECT count(*)::int AS total FROM tnm_private.post_settlement_support_evidence')).rows).toEqual([{ total: 2 }]);
  });

  it('keeps case and evidence rows private and append-only', async () => {
    expect((await db.query(`SELECT
      has_table_privilege('tnm_backend','tnm_private.post_settlement_support_cases','SELECT') AS direct_case,
      has_table_privilege('service_role','tnm_private.post_settlement_support_evidence','SELECT') AS direct_evidence,
      has_function_privilege('authenticated','tnm_private.post_settlement_support_create(uuid,uuid,uuid,uuid,text)','EXECUTE') AS public_rpc,
      has_function_privilege('tnm_backend','tnm_private.post_settlement_support_create(uuid,uuid,uuid,uuid,text)','EXECUTE') AS backend_rpc`)).rows)
      .toEqual([{ direct_case: false, direct_evidence: false, public_rpc: false, backend_rpc: true }]);
    await expect(db.exec('UPDATE tnm_private.post_settlement_support_cases SET content = content')).rejects.toMatchObject({ code: '23514' });
    await expect(db.exec('DELETE FROM tnm_private.post_settlement_support_evidence')).rejects.toMatchObject({ code: '23514' });
  });

  it('applies only independently approved instructions once and preserves the historical class settlement', async () => {
    const legalCase = (await submit(owner, posted).expect(201)).body;
    const otherCase = (await submit(counterparty, posted).expect(201)).body;
    const evidence = (await upload(owner, legalCase.id, randomUUID()).expect(201)).body;
    const otherEvidence = (await upload(counterparty, otherCase.id, randomUUID()).expect(201)).body;
    const casePath = `${support}/${legalCase.id}`;
    const adminCasePath = `${queue}/${legalCase.id}`;
    const proposal = {
      operationId: randomUUID(), authority: 'Issuing Authority', decisionReference: 'DEC 2026-01',
      effectiveAt: '2026-11-01T08:00:00+07:00', evidenceId: evidence.id,
      verificationNote: 'The signed instruction and its effective date were checked against the issuing authority.',
      kind: 'wallet_transfer', fromRole: 'learner', amountMinor: '25000',
    };
    const post = (actor: typeof owner, path: string, body: object) =>
      as(http(app.getHttpServer()).post(path), actor).send(body);
    const create = `${adminCasePath}/legal-instructions`;
    await post(owner, create, proposal).expect(403);
    await post(admin, create, { ...proposal, decisionReference: '\t\r\n' }).expect(400);
    await post(admin, create, { ...proposal, evidenceId: otherEvidence.id }).expect(400);
    await post(admin, create, { ...proposal, amountMinor: '9223372036854775808' }).expect(400);
    const instruction = (await post(admin, create, proposal).expect(201)).body;
    expect(instruction).toMatchObject({ caseId: legalCase.id, requestId: posted,
      status: 'proposed', fromRole: 'learner', amountMinor: '25000' });
    expect((await post(admin, create, proposal).expect(201)).body).toEqual(instruction);
    await post(admin, create, { ...proposal, amountMinor: '25001' }).expect(409);
    await as(http(app.getHttpServer()).get(casePath), owner).expect(200)
      .expect(({ body }) => expect(body.legalInstructions).toEqual([]));
    await as(http(app.getHttpServer()).get(adminCasePath), admin).expect(200)
      .expect(({ body }) => expect(body.legalInstructions).toMatchObject([{
        ...instruction, evidenceId: evidence.id, proposedBy: admin.accountId,
      }]));

    const readHistorical = () => db.query(`SELECT to_jsonb(l) AS transaction, to_jsonb(s) AS closeout
      FROM public.ledger_transactions l JOIN tnm_private.class_financial_settlements s ON s.ledger_transaction_id=l.id
      WHERE s.request_id=$1`, [posted]);
    const history = await readHistorical();
    const reviewPath = `${create}/${instruction.id}/review`;
    const approval = { operationId: randomUUID(), decision: 'approve', reason: 'Independently confirmed authority, effective date, and exact transfer.' };
    await post(admin, reviewPath, approval).expect(403);
    await post(sameSubject, reviewPath, approval).expect(403);
    const recorded = (await post(reviewer, reviewPath, approval).expect(201)).body;
    expect(recorded).toMatchObject({ instructionId: instruction.id, status: 'approved', ledgerTransactionId: expect.any(String) });
    expect((await post(reviewer, reviewPath, approval).expect(201)).body).toEqual(recorded);
    await post(reviewer, reviewPath, { ...approval, reason: 'A different review can never overwrite the original recorded review.' }).expect(409);

    const transactions = () => db.query(`SELECT l.id,l.status,l.transaction_type,l.metadata->>'approved_by' AS reviewer,
      e.financial_account_id AS account,e.amount_minor::text AS amount
      FROM public.ledger_transactions l JOIN public.ledger_entries e ON e.transaction_id=l.id
      WHERE l.reference_type='post_settlement_legal_instruction' ORDER BY e.amount_minor`);
    const approvedLedger = await transactions();
    expect(approvedLedger.rows).toEqual([
      { id: recorded.ledgerTransactionId, status: 'posted', transaction_type: 'manual_adjustment',
        reviewer: reviewer.accountId, account: learnerWallet, amount: '-25000' },
      { id: recorded.ledgerTransactionId, status: 'posted', transaction_type: 'manual_adjustment',
        reviewer: reviewer.accountId, account: tutorWallet, amount: '25000' },
    ]);
    await as(http(app.getHttpServer()).get(casePath), owner).expect(200)
      .expect(({ body }) => expect(body.legalInstructions).toEqual([{
        ...instruction, status: 'approved', ledgerTransactionId: recorded.ledgerTransactionId, reviewedAt: recorded.reviewedAt,
      }]));

    const duplicateCreate = `${queue}/${otherCase.id}/legal-instructions`;
    const duplicate = (await post(admin, duplicateCreate, {
      ...proposal, operationId: randomUUID(), evidenceId: otherEvidence.id,
      authority: '\tissuing  authority ', decisionReference: 'Dec 2026-01\t',
    }).expect(201)).body;
    await post(reviewer, `${duplicateCreate}/${duplicate.id}/review`, { ...approval, operationId: randomUUID() }).expect(409)
      .expect(({ body }) => expect(body.code).toEqual('SUPPORT_LEGAL_CONFLICT'));

    const unfunded = (await post(admin, create, {
      ...proposal, operationId: randomUUID(), decisionReference: 'DEC 2026-02', amountMinor: '75001',
    }).expect(201)).body;
    const unfundedPath = `${create}/${unfunded.id}/review`;
    await post(reviewer, unfundedPath, { ...approval, operationId: randomUUID() }).expect(409)
      .expect(({ body }) => expect(body.code).toEqual('SUPPORT_LEGAL_AVAILABLE_BALANCE'));
    await post(reviewer, unfundedPath, { ...approval, operationId: randomUUID(), decision: 'reject' }).expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ status: 'rejected', ledgerTransactionId: null }));

    const recordOnly = (await post(admin, create, {
      ...proposal, operationId: randomUUID(), decisionReference: 'DEC 2026-03',
      kind: 'record_only', amountMinor: undefined, fromRole: undefined,
    }).expect(201)).body;
    await post(reviewer, `${create}/${recordOnly.id}/review`, { ...approval, operationId: randomUUID() }).expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ status: 'approved', ledgerTransactionId: null }));

    expect((await readHistorical()).rows).toEqual(history.rows);
    expect((await transactions()).rows).toEqual(approvedLedger.rows);
    await expect(db.query('UPDATE tnm_private.post_settlement_legal_instructions SET amount_minor = 1 WHERE id = $1', [instruction.id]))
      .rejects.toMatchObject({ code: '23514' });
    await expect(db.query('DELETE FROM tnm_private.post_settlement_legal_reviews WHERE instruction_id = $1', [instruction.id]))
      .rejects.toMatchObject({ code: '23514' });
  });
});
