import { offlineHere } from './location-fixture.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TutorsService } from '../src/tutors/tutors.service.js';

const enabled = process.env.AUTH02_LOCAL_INTEGRATION === '1';
describe.runIf(enabled)('Tutor setup with actual tnm_backend on complete disposable migrations', () => {
  let admin: Pool;
  let runtime: Pool;
  let prisma: PrismaService;
  let service: TutorsService;
  let owner: string;
  let otherOwner: string;
  let tutorId: string;
  let levels: string[];

  async function actor() {
    const base = process.env.AUTH02_TEST_SUPABASE_URL!;
    const created = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `tutor-setup-${randomUUID()}@example.test`, password: randomBytes(20).toString('hex'), email_confirm: true }),
    });
    expect(created.status).toBe(200);
    const auth = await created.json();
    const user = await admin.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name)
      VALUES ($1,'tutor','Synthetic Tutor setup','Synthetic Tutor setup') RETURNING id`, [auth.id]);
    const profile = await admin.query('INSERT INTO public.tutor_profiles(user_id) VALUES ($1) RETURNING id', [user.rows[0].id]);
    return { userId: user.rows[0].id, tutorId: profile.rows[0].id };
  }

  beforeAll(async () => {
    const database = new URL(process.env.AUTH02_TEST_RUNTIME_DATABASE_URL!);
    const adminDatabase = new URL(process.env.AUTH02_TEST_DATABASE_URL!);
    if (database.hostname !== '127.0.0.1' || database.username !== 'tnm_backend' || database.pathname !== '/auth02_test'
      || database.hostname !== adminDatabase.hostname || database.port !== adminDatabase.port || database.pathname !== adminDatabase.pathname
      || new URL(process.env.AUTH02_TEST_SUPABASE_URL!).hostname !== '127.0.0.1'
      || !process.env.AUTH02_TEST_RUN_ID?.startsWith('auth02-disposable-')) throw new Error('Only labelled disposable Tutor test environment is authorized');
    admin = new Pool({ connectionString: adminDatabase.href });
    runtime = new Pool({ connectionString: database.href });
    expect((await admin.query('SELECT run_id FROM public.auth02_test_environment')).rows).toEqual([{ run_id: process.env.AUTH02_TEST_RUN_ID }]);
    expect((await runtime.query(`SELECT current_user AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user`)).rows)
      .toEqual([{ name: 'tnm_backend', rolsuper: false, rolbypassrls: false }]);
    prisma = new PrismaService(new ConfigService({ DATABASE_URL: database.href }));
    await prisma.$connect(); service = new TutorsService(prisma, offlineHere());
    levels = (await admin.query('SELECT id FROM public.education_levels WHERE is_active ORDER BY id LIMIT 2')).rows.map(row => row.id);
    expect(levels).toHaveLength(2);
  });
  beforeEach(async () => {
    const first = await actor(); const second = await actor();
    owner = first.userId; tutorId = first.tutorId; otherOwner = second.userId;
  });
  afterAll(async () => { await prisma?.$disconnect(); await runtime?.end(); await admin?.end(); });

  it('persists ordinary setup before KYC, scopes ownership and never grants approval or fees', async () => {
    await service.updateOwnProfile(owner, { formats: ['online', 'in_person'], educationLevelIds: levels, experienceMonths: 24 });
    const profile = await service.getOwnProfile(owner);
    expect(profile.tutor_formats.map(row => row.format)).toEqual(['in_person', 'online']);
    expect(profile.tutor_levels.map(row => row.education_level_id)).toEqual(levels);
    expect(profile.experience_months).toBe(24); expect(profile.moderation_status).toBe('pending');
    expect((await service.getOwnProfile(otherOwner)).tutor_formats).toEqual([]);
    expect((await runtime.query('SELECT identity_verification_status FROM public.users WHERE id=$1', [owner])).rows[0].identity_verification_status).toBe('unverified');
    await expect(runtime.query("UPDATE public.tutor_profiles SET moderation_status='approved' WHERE id=$1", [tutorId])).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query("UPDATE public.tutor_profiles SET base_fee_minor=1 WHERE id=$1", [tutorId])).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('UPDATE public.education_levels SET is_active=false WHERE id=$1', [levels[0]])).rejects.toMatchObject({ code: '42501' });
  });
  it('rejects inactive/missing level and rolls back the whole requested profile replacement', async () => {
    await service.updateOwnProfile(owner, { formats: ['online'], educationLevelIds: [levels[0]], bio: 'Original' });
    await expect(service.updateOwnProfile(owner, { formats: ['in_person'], educationLevelIds: [randomUUID()], bio: 'Do not persist' })).rejects.toMatchObject({ status: 400 });
    const profile = await service.getOwnProfile(owner);
    expect(profile.tutor_formats.map(row => row.format)).toEqual(['online']);
    expect(profile.tutor_levels.map(row => row.education_level_id)).toEqual([levels[0]]); expect(profile.bio).toBe('Original');
    const inactive = await admin.query(`INSERT INTO public.education_levels(code,name,sort_order,is_active)
      VALUES ($1,'Synthetic inactive level',999,false) RETURNING id`, [`test-${randomUUID()}`]);
    await expect(service.updateOwnProfile(owner, { educationLevelIds: [inactive.rows[0].id] })).rejects.toMatchObject({ status: 400 });
    await service.updateOwnProfile(owner, { formats: [], educationLevelIds: [] });
    expect((await service.getOwnProfile(owner)).tutor_levels).toEqual([]);
  });
  it('returns an owned base address as a nullable object and rejects a foreign address assignment', async () => {
    expect((await service.getOwnProfile(owner)).user_addresses).toBeNull();
    await service.updateOwnProfile(owner, { addressLine: 'Synthetic owned home address' });
    const owned = await service.getOwnProfile(owner);
    expect(owned.user_addresses).toEqual({ id: owned.base_address_id, label: 'Home', address_line: 'Synthetic owned home address' });
    await service.updateOwnProfile(otherOwner, { addressLine: 'Synthetic foreign home address' });
    const foreign = await service.getOwnProfile(otherOwner);
    await expect(admin.query('UPDATE public.tutor_profiles SET base_address_id=$1 WHERE id=$2', [foreign.base_address_id, tutorId]))
      .rejects.toMatchObject({ code: 'P0001', message: 'tutor_profiles.base_address_id must belong to tutor_profiles.user_id' });
    const preserved = await service.getOwnProfile(owner);
    expect(preserved.base_address_id).toBe(owned.base_address_id);
    expect(preserved.user_addresses).toEqual(owned.user_addresses);
  });
  it('retires the shared pool without mutating existing history', async () => {
    const before = (await runtime.query('SELECT * FROM public.tutor_availability_slots WHERE tutor_id=$1 ORDER BY id', [tutorId])).rows;
    await expect(service.getOwnAvailability(owner, new Date(), new Date())).rejects.toMatchObject({ status: 410 });
    await expect(service.updateOwnAvailability(owner, { expectedRevision: '0', from: '', to: '', slots: [] })).rejects.toMatchObject({ status: 410 });
    expect((await runtime.query('SELECT * FROM public.tutor_availability_slots WHERE tutor_id=$1 ORDER BY id', [tutorId])).rows).toEqual(before);
  });
  it('rejects legacy subject PATCH rather than claiming an update succeeded', async () => {
    const subject = (await admin.query('SELECT id FROM public.subjects WHERE is_active ORDER BY id LIMIT 1')).rows[0].id;
    await service.createOwnSubject(owner, { subjectId: subject });
    await expect(service.patchOwnSubject(owner, subject, {})).rejects.toMatchObject({ status: 400, response: { code: 'EMPTY_TUTOR_SUBJECT_UPDATE' } });
    await expect(service.patchOwnSubject(otherOwner, subject, {})).rejects.toMatchObject({ status: 404 });
    expect((await service.getOwnProfile(owner)).tutor_subjects.map(row => row.subject_id)).toEqual([subject]);
  });
  it('serializes simultaneous complete setup replacements without mixing fields', async () => {
    await Promise.all([
      service.updateOwnProfile(owner, { formats: ['online'], educationLevelIds: [levels[0]], experienceMonths: 3 }),
      service.updateOwnProfile(owner, { formats: ['in_person'], educationLevelIds: [levels[1]], experienceMonths: 9 }),
    ]);
    const profile = await service.getOwnProfile(owner);
    expect([
      { formats: ['online'], levels: [levels[0]], months: 3 }, { formats: ['in_person'], levels: [levels[1]], months: 9 },
    ]).toContainEqual({ formats: profile.tutor_formats.map(row => row.format), levels: profile.tutor_levels.map(row => row.education_level_id), months: profile.experience_months });
  });
  it('rechecks a suspended or stale-role actor inside the database transaction', async () => {
    await admin.query("UPDATE public.users SET status='suspended' WHERE id=$1", [owner]);
    await expect(service.updateOwnProfile(owner, { formats: ['online'] })).rejects.toMatchObject({ status: 403 });
    await expect(admin.query("UPDATE public.users SET role='learner' WHERE id=$1", [owner]))
      .rejects.toMatchObject({ code: '23514', message: 'AUTH_ACCOUNT_OWNER_IMMUTABLE' });
    const auth = await fetch(`${process.env.AUTH02_TEST_SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.AUTH02_TEST_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `stale-role-${randomUUID()}@example.test`, password: randomBytes(20).toString('hex'), email_confirm: true }),
    });
    expect(auth.status).toBe(200);
    const identity = await auth.json();
    const learner = (await admin.query(`INSERT INTO public.users(auth_user_id,role,full_name,display_name)
      VALUES($1,'learner','Synthetic learner','Synthetic learner') RETURNING id`, [identity.id])).rows[0].id;
    await expect(service.updateOwnProfile(learner, { formats: ['online'] })).rejects.toMatchObject({ status: 404 });
    await admin.query("UPDATE public.users SET status='active' WHERE id=$1", [owner]);
    expect((await admin.query('SELECT role FROM public.users WHERE id=$1', [owner])).rows[0].role).toBe('tutor');
    expect((await service.getOwnProfile(owner)).tutor_formats).toEqual([]);
  });
});
