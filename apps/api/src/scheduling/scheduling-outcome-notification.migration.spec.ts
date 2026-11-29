import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const migration = readFileSync(new URL(
  '../../../../supabase/migrations/20261128101100_scheduling_outcome_notification.sql', import.meta.url,
), 'utf8');
const learner = randomUUID();
const tutor = randomUUID();
const profile = randomUUID();
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
    CREATE SCHEMA tnm_private;
    GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
    CREATE TABLE public.users(id uuid PRIMARY KEY);
    CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.users);
    CREATE TABLE public.tutoring_requests(
      id uuid PRIMARY KEY, learner_id uuid NOT NULL REFERENCES public.users,
      tutor_id uuid NOT NULL REFERENCES public.tutor_profiles, status varchar(24) NOT NULL DEFAULT 'pending'
    );
    CREATE TABLE tnm_private.scheduling_candidates(request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests);
    CREATE TABLE public.notifications(
      recipient_id uuid NOT NULL REFERENCES public.users, type varchar(50), title varchar(200), body text
    );
    INSERT INTO public.users VALUES ('${learner}'),('${tutor}');
    INSERT INTO public.tutor_profiles VALUES ('${profile}','${tutor}');
    GRANT UPDATE(status), SELECT(id) ON public.tutoring_requests TO tnm_backend;
  `);
  await db.exec(migration);
}, 60_000);
afterAll(async () => { await db?.close(); });

async function createRequest(queued = true) {
  const request = randomUUID();
  await db.query('INSERT INTO public.tutoring_requests(id,learner_id,tutor_id) VALUES ($1,$2,$3)', [request, learner, profile]);
  if (queued) await db.query('INSERT INTO tnm_private.scheduling_candidates VALUES ($1)', [request]);
  return request;
}

async function finish(request: string, outcome: string) {
  await db.transaction(async tx => {
    await tx.exec('SET LOCAL ROLE tnm_backend');
    await tx.query('UPDATE public.tutoring_requests SET status=$1 WHERE id=$2', [outcome, request]);
  });
}

it('records one durable outcome and delivers once to each participant for candidate conflicts and expiry', async () => {
  const conflict = await createRequest();
  const expired = await createRequest();
  for (const [request, status] of [[conflict, 'schedule_conflict'], [expired, 'expired']]) {
    await finish(request, status);
    await finish(request, status);
  }
  expect((await db.query('SELECT request_id,outcome FROM tnm_private.scheduling_outcome_outbox')).rows).toEqual(
    expect.arrayContaining([
      { request_id: conflict, outcome: 'schedule_conflict' },
      { request_id: expired, outcome: 'expired' },
    ]),
  );
  expect((await db.query(`
    SELECT recipient_id,type,title,count(*)::int AS deliveries FROM public.notifications
    GROUP BY recipient_id,type,title
  `)).rows).toEqual(expect.arrayContaining([learner, tutor].map(recipient_id => ({
    recipient_id, type: 'class_registration_unsuccessful', title: 'Đăng ký không thành công', deliveries: 2,
  }))));
  expect((await db.query("SELECT count(*)::int AS count FROM tnm_private.scheduling_outcome_outbox")).rows).toEqual([{ count: 2 }]);
  expect((await db.query(`SELECT has_table_privilege('tnm_backend',
    'tnm_private.scheduling_outcome_outbox','INSERT') AS runtime_can_forge
  `)).rows).toEqual([{ runtime_can_forge: false }]);
});

it('ignores requests outside scheduler admission and rolls back deliveries with the caller transaction', async () => {
  const unqueued = await createRequest(false);
  const accepted = await createRequest();
  const cancelled = await createRequest();
  const rolledBack = await createRequest();
  const before = (await db.query('SELECT count(*)::int AS count FROM public.notifications')).rows;
  await finish(unqueued, 'expired');
  await finish(accepted, 'accepted');
  await finish(cancelled, 'cancelled');
  await expect(db.transaction(async tx => {
    await tx.query("UPDATE public.tutoring_requests SET status='schedule_conflict' WHERE id=$1", [rolledBack]);
    expect((await tx.query('SELECT outcome FROM tnm_private.scheduling_outcome_outbox WHERE request_id=$1', [rolledBack])).rows)
      .toEqual([{ outcome: 'schedule_conflict' }]);
    throw new Error('subsequent terminal work failed');
  })).rejects.toThrow('subsequent terminal work failed');
  expect((await db.query('SELECT count(*)::int AS count FROM public.notifications')).rows).toEqual(before);
  expect((await db.query('SELECT request_id FROM tnm_private.scheduling_outcome_outbox WHERE request_id=ANY($1::uuid[])',
    [[unqueued, accepted, cancelled, rolledBack]])).rows).toEqual([]);
  expect((await db.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [rolledBack])).rows)
    .toEqual([{ status: 'pending' }]);
});
