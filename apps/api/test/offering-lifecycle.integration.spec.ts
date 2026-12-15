import { offlineRouting } from './location-fixture.js';
import { offlineDistances } from './location-fixture.js';
import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { SchedulingService } from '../src/scheduling/scheduling.service.js';
import { ClassesService } from '../src/classes/classes.service.js';
import { TutorDiscoveryService } from '../src/tutors/discovery/tutor-discovery.service.js';
import { TutorDiscoveryQueryDto } from '../src/tutors/discovery/tutor-discovery-query.dto.js';

describe.runIf(process.env.AUTH02_LOCAL_INTEGRATION === '1')('Offering lifecycle on real disposable tnm_backend', () => {
  let admin: Pool; let runtime: Pool; let prisma: PrismaService; let service: ClassesService; let discovery: TutorDiscoveryService;
  let owner: string; let other: string; let tutorId: string; let disciplineId: string; let levels: string[];

  async function actor() {
    const response = await fetch(`${process.env.AUTH02_TEST_SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `offering-${randomUUID()}@example.test`, password: randomBytes(20).toString('hex'), email_confirm: true }),
    });
    expect(response.status).toBe(200);
    const auth = await response.json();
    const userId = (await admin.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name) VALUES($1,'tutor','Synthetic offering','Synthetic offering') RETURNING id`, [auth.id])).rows[0].id;
    const profileId = (await admin.query('INSERT INTO public.tutor_profiles(user_id) VALUES($1) RETURNING id', [userId])).rows[0].id;
    return { userId, profileId };
  }
  async function verify(approve = true) {
    await admin.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,
      document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
      VALUES($1,'identity_card','test-only/offering',$2,$3,1,'Synthetic offering','1995-01-01','image/png',1,$4,'verified','provider',now())`,
    [owner, Buffer.from('synthetic-test-ciphertext'), randomBytes(32), '0'.repeat(64)]);
    await admin.query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
      VALUES($1,'other','Synthetic tutor','Synthetic workplace') ON CONFLICT(tutor_id) DO NOTHING`, [tutorId]);
    await admin.query(`INSERT INTO tnm_private.role_policy_acceptances(account_id,auth_user_id,role,kind,document_id,content_hash,
      session_id,login_method,grant_id,credential_revision,grant_revision,operation_id)
      SELECT $1,u.auth_user_id,d.role,d.kind,d.id,d.content_hash,gen_random_uuid(),'email_password',gen_random_uuid(),1,1,gen_random_uuid()
      FROM public.users u CROSS JOIN LATERAL (
        SELECT DISTINCT ON(kind) id,role,kind,content_hash FROM tnm_private.role_policy_documents
        WHERE role='tutor' AND effective_at<=clock_timestamp() ORDER BY kind,effective_at DESC
      ) d WHERE u.id=$1 ON CONFLICT(account_id,role,kind,document_id) DO NOTHING`, [owner]);
    const accepted = await admin.query(`SELECT jsonb_array_length(tnm_private.class_participant_role_documents($1,'tutor',clock_timestamp())) AS total,
      (SELECT count(*)::int FROM jsonb_array_elements(tnm_private.class_participant_role_documents($1,'tutor',clock_timestamp())) d WHERE d->>'acceptanceId' IS NOT NULL) AS accepted`, [owner]);
    expect(accepted.rows[0]).toEqual({ total: 2, accepted: 2 });
    if (approve) await admin.query("UPDATE public.tutor_profiles SET moderation_status='approved' WHERE id=$1", [tutorId]);
  }
  function input() { return { schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 1, startsAt: '18:00' }] }, operationId: randomUUID(), disciplineId, title: 'Toán cố định', feePerSessionMinor: '250000', sessionMinutes: 45, formats: ['online'], status: 'draft' as const, educationLevelIds: [levels[0]] }; }

  beforeAll(async () => {
    const url = new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!); const operator = new URL(process.env.AUTH02_TEST_DATABASE_URL!);
    if (url.hostname !== '127.0.0.1' || url.username !== 'tnm_backend' || url.pathname !== '/auth02_test'
      || url.hostname !== operator.hostname || url.port !== operator.port || url.pathname !== operator.pathname
      || !process.env.AUTH02_TEST_RUN_ID?.startsWith('auth02-disposable-') || new URL(process.env.AUTH02_TEST_SUPABASE_URL!).hostname !== '127.0.0.1') throw new Error('Only labelled disposable offering test environment is authorized');
    admin = new Pool({ connectionString: operator.href }); runtime = new Pool({ connectionString: url.href });
    expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows).toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    expect((await runtime.query('SELECT current_user AS role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows).toEqual([{ role: 'tnm_backend', rolsuper: false, rolbypassrls: false }]);
    await admin.query(`INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
      SELECT 'tutor',kind,'offering-ci-v1',clock_timestamp()-interval '1 day','Offering test fixture',
        encode(sha256(convert_to('Offering test fixture','UTF8')),'hex'),ARRAY['https://example.test/fixture']
      FROM unnest(ARRAY['terms_and_policy','role_commitment']) k(kind)
      WHERE NOT EXISTS (SELECT 1 FROM tnm_private.role_policy_documents d WHERE d.role='tutor' AND d.kind=k.kind AND d.effective_at<=clock_timestamp())
      ON CONFLICT(role,kind,version) DO NOTHING`);
    prisma = new PrismaService(new ConfigService({ DATABASE_URL: url.href })); await prisma.$connect(); service = new ClassesService(prisma, new SchedulingService(prisma), offlineRouting()); discovery = new TutorDiscoveryService(prisma, offlineDistances());
    disciplineId = (await admin.query("SELECT id FROM public.disciplines WHERE is_active AND level_scheme IN ('academic','mixed') ORDER BY id LIMIT 1")).rows[0].id;
    levels = (await admin.query("SELECT id FROM public.education_levels WHERE is_active AND is_selectable AND code IN ('GRADE_6','GRADE_7') ORDER BY code")).rows.map(row => row.id);
    expect(levels).toHaveLength(2);
  });
  beforeEach(async () => { const a = await actor(); const b = await actor(); owner = a.userId; tutorId = a.profileId; other = b.userId; });
  afterAll(async () => { await prisma?.$disconnect(); await runtime?.end(); await admin?.end(); });

  it('creates and retries draft before KYC; stores per-offering level and canonical tuition atomically', async () => {
    const body = input(); const row = await service.createOffering(owner, body);
    expect(await service.createOffering(owner, body)).toEqual(row);
    const detail = await service.offeringDetail(owner, row.id);
    expect(detail.status).toBe('draft'); expect(detail.feePerSessionMinor).toBe('250000');
    expect(detail.tutor_offering_education_levels.map(item => item.education_level_id)).toEqual([levels[0]]);
    await expect(service.offeringDetail(other, row.id)).rejects.toMatchObject({ status: 404 });
    expect((await runtime.query('SELECT fee_minor FROM public.tutor_offerings WHERE id=$1', [row.id])).rows).toEqual([{ fee_minor: null }]);
  });
  it('rejects invalid catalog without persisting offering or receipt', async () => {
    const body = { ...input(), educationLevelIds: [randomUUID()] };
    await expect(service.createOffering(owner, body)).rejects.toMatchObject({ status: 400 });
    expect((await runtime.query('SELECT id FROM public.tutor_offerings WHERE tutor_id=$1', [tutorId])).rows).toEqual([]);
    expect((await runtime.query('SELECT operation_id FROM public.core_api_mutation_receipts WHERE actor_user_id=$1', [owner])).rows).toEqual([]);
  });
  it('requires identity and independent approval to publish, preserving default compatible active creation', async () => {
    const row = await service.createOffering(owner, input());
    await expect(service.publishOffering(owner, row.id)).rejects.toMatchObject({ status: 403 });
    await verify(false); await expect(service.publishOffering(owner, row.id)).rejects.toMatchObject({ status: 409 });
    await admin.query("UPDATE public.tutor_profiles SET moderation_status='approved' WHERE id=$1", [tutorId]);
    expect(await service.publishOffering(owner, row.id)).toEqual({ id: row.id, status: 'active', moderation_status: 'approved' });
    expect(await service.publishOffering(owner, row.id)).toEqual({ id: row.id, status: 'active', moderation_status: 'approved' });
    const body = input(); const { status: _draft, ...compatible } = body;
    expect((await service.createOffering(owner, { ...compatible, title: 'Đại số thực hành nâng cao' })).status).toBe('active');
  });
  it('patches drafts transactionally; rejects outsider, published edits and canonical fee updates', async () => {
    const row = await service.createOffering(owner, input());
    await expect(service.patchOffering(other, row.id, { title: 'Foreign' })).rejects.toMatchObject({ status: 404 });
    await service.patchOffering(owner, row.id, { title: 'Toán 11', formats: ['in_person'], educationLevelIds: [levels[1]] });
    await expect(service.patchOffering(owner, row.id, { title: 'Do not persist', educationLevelIds: [randomUUID()] })).rejects.toMatchObject({ status: 400 });
    const saved = await service.offeringDetail(owner, row.id); expect(saved.title).toBe('Toán 11'); expect(saved.feePerSessionMinor).toBe('250000');
    expect(saved.tutor_offering_formats).toEqual([{ format: 'in_person' }]);
    await verify(); await service.publishOffering(owner, row.id);
    await expect(service.patchOffering(owner, row.id, { title: 'Published edit' })).rejects.toMatchObject({ status: 409 });
    await expect(runtime.query('UPDATE public.class_listing_prices SET fee_per_session_minor=1 WHERE tutor_offering_id=$1', [row.id])).rejects.toMatchObject({ code: '42501' });
  });
  it('matches discipline, education level and format on one offering and returns content/catalog names', async () => {
    await verify(); const a = await service.createOffering(owner, { ...input(), status: 'active', formats: ['online'] });
    await service.createOffering(owner, { ...input(), operationId: randomUUID(), title: 'Đại số thực hành nâng cao', status: 'active', formats: ['in_person'], educationLevelIds: [levels[1]] });
    const mixed = await discovery.list(Object.assign(new TutorDiscoveryQueryDto(), { disciplineId, educationLevelId: levels[0], format: 'in_person' }));
    expect(mixed.data.some(row => row.id === tutorId)).toBe(false);
    const matched = await discovery.list(Object.assign(new TutorDiscoveryQueryDto(), { disciplineId, educationLevelId: levels[0], format: 'online' }));
    const found = matched.data.find(row => row.id === tutorId); expect(found).toBeDefined();
    expect(found?.tutor_offerings).toHaveLength(1); expect(found?.tutor_offerings[0]).toMatchObject({ id: a.id, title: 'Toán cố định', class_listing_prices: { fee_per_session_minor: '250000' } });
    expect(found?.tutor_offerings[0].disciplines.name).toEqual(expect.any(String));
  });
  it('serializes concurrent publication and prevents archived drafts from publishing', async () => {
    const row = await service.createOffering(owner, input()); await verify();
    expect(await Promise.all([service.publishOffering(owner, row.id), service.publishOffering(owner, row.id)])).toEqual([{ id: row.id, status: 'active', moderation_status: 'approved' }, { id: row.id, status: 'active', moderation_status: 'approved' }]);
    const draft = await service.createOffering(other, input()); await service.archiveOffering(other, draft.id);
    expect((await service.offeringDetail(other, draft.id)).status).toBe('archived');
    await expect(service.patchOffering(other, draft.id, { title: 'Reopen' })).rejects.toMatchObject({ status: 409 });
  });

  it('rolls back edited content and relation replacements after an actual database constraint failure', async () => {
    const row = await service.createOffering(owner, input());
    await admin.query(`ALTER TABLE public.tutor_offering_formats ADD CONSTRAINT offering_fixture_rollback CHECK(offering_id <> '${row.id}'::uuid OR format <> 'in_person') NOT VALID`);
    try {
      await expect(service.patchOffering(owner, row.id, { title: 'Must roll back', educationLevelIds: [levels[1]], formats: ['in_person'] })).rejects.toMatchObject({ status: 409 });
      const saved = await service.offeringDetail(owner, row.id);
      expect(saved.title).toBe('Toán cố định'); expect(saved.tutor_offering_formats).toEqual([{ format: 'online' }]);
      expect(saved.tutor_offering_education_levels.map(item => item.education_level_id)).toEqual([levels[0]]);
    } finally { await admin.query('ALTER TABLE public.tutor_offering_formats DROP CONSTRAINT offering_fixture_rollback'); }
  });
  it('archives an existing published offering even when its catalog later becomes inactive', async () => {
    const row=await service.createOffering(owner,input());await verify();await service.publishOffering(owner,row.id);
    await admin.query('UPDATE public.disciplines SET is_active=false WHERE id=$1',[disciplineId]);
    try {
      await expect(service.archiveOffering(owner,row.id)).resolves.toEqual({id:row.id,status:'archived'});
      const detail=await service.offeringDetail(owner,row.id);
      expect(detail.status).toBe('archived');expect(detail.feePerSessionMinor).toBe('250000');
    } finally {await admin.query('UPDATE public.disciplines SET is_active=true WHERE id=$1',[disciplineId]);}
  });

  it('enforces actual runtime ownership and published relation immutability under explicit actor context', async () => {
    const row = await service.createOffering(owner, input()); const connection = await runtime.connect();
    try {
      await connection.query('BEGIN'); await connection.query("SELECT set_config('tnm.actor_user_id',$1,true)", [other]);
      expect((await connection.query("UPDATE public.tutor_offerings SET title='Foreign write' WHERE id=$1 RETURNING id", [row.id])).rows).toEqual([]);
      await expect(connection.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [row.id, levels[1]])).rejects.toMatchObject({ code: '42501' });
      await connection.query('ROLLBACK'); await verify(); await service.publishOffering(owner, row.id);
      await connection.query('BEGIN'); await connection.query("SELECT set_config('tnm.actor_user_id',$1,true)", [owner]);
      await expect(connection.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')", [row.id])).rejects.toMatchObject({ code: '42501' });
    } finally { await connection.query('ROLLBACK'); connection.release(); }
  });

  it('rejects suspended draft setup and transaction receipt replay without creating new data', async () => {
    const body = input(); await service.createOffering(owner, body);
    await admin.query("UPDATE public.users SET status='suspended' WHERE id=$1", [owner]);
    await expect(service.createOffering(owner, body)).rejects.toMatchObject({ status: 403 });
    await expect(service.createOffering(owner, { ...body, operationId: randomUUID() })).rejects.toMatchObject({ status: 403 });
    expect((await runtime.query('SELECT id FROM public.tutor_offerings WHERE tutor_id=$1', [tutorId])).rows).toHaveLength(1);
  });
});
