import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const actors = { learner: randomUUID(), tutor: randomUUID(), tutorProfile: randomUUID() };
const fixture = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
CREATE SCHEMA tnm_private;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text,auth_user_id uuid);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,learner_id uuid,tutor_id uuid,status text);
CREATE TABLE public.lessons(id uuid PRIMARY KEY,request_id uuid,learner_id uuid,tutor_id uuid,starts_at timestamptz);
CREATE TABLE public.account_warnings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,reason text,
  issued_at timestamptz,revoked_at timestamptz,revoke_reason text);
CREATE TABLE public.account_restrictions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,
  restriction_type text,reason text,starts_at timestamptz,ends_at timestamptz,lifted_at timestamptz);
CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
CREATE TABLE public.audit_logs(action text,entity_type text,entity_id uuid,metadata jsonb);
CREATE TABLE tnm_private.class_terminations(id uuid PRIMARY KEY,request_id uuid UNIQUE,requested_by uuid,
  requested_role text,effective_at timestamptz,agreed boolean);
CREATE TABLE tnm_private.class_termination_financial_audits(termination_id uuid PRIMARY KEY,
  audited_at timestamptz DEFAULT clock_timestamp(),exempt boolean NOT NULL,reason text DEFAULT 'Verified fixture review');
CREATE TABLE tnm_private.class_appeal_cases(id uuid PRIMARY KEY,request_id uuid,issue_kind text,subject_id uuid,
  lesson_id uuid,responsible_account_id uuid,responsible_role text,affects_class_totals boolean,
  resolved_at timestamptz,finalized_at timestamptz,reopened_at timestamptz);
CREATE TABLE tnm_private.class_appeal_decisions(case_id uuid,phase text,outcome text,PRIMARY KEY(case_id,phase));
`;

type Role = 'learner' | 'tutor';
type Window = { anchor_request_id: string; opened: string; ends: string; request_ids: string[] };

describe('Verified voluntary termination discipline migration', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(fixture);
    const appeals = migration('20261128025415_audited_unilateral_class_termination');
    await db.exec(appeals.slice(appeals.indexOf('CREATE FUNCTION tnm_private.class_termination_appeal_subject'),
      appeals.indexOf('CREATE FUNCTION tnm_private.class_termination_appeal_evidence_scoped')));
    const restrictions = migration('20261128004213_bilateral_new_class_restrictions');
    await db.exec(restrictions.slice(restrictions.indexOf('CREATE FUNCTION tnm_private.class_restriction_active'),
      restrictions.indexOf('CREATE OR REPLACE FUNCTION tnm_private.tutor_new_class_allowed')));
    await db.exec(migration('20261128105000_class_termination_discipline'));
  });
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec('BEGIN');
    await db.query("INSERT INTO public.users VALUES($1,'learner',$3),($2,'tutor',$3)",
      [actors.learner,actors.tutor,randomUUID()]);
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)', [actors.tutorProfile,actors.tutor]);
  });
  afterEach(async () => { await db.exec('ROLLBACK'); });

  async function incident(age: string | number, role: Role = 'learner', agreed = false) {
    const request = randomUUID(), termination = randomUUID(), lesson = randomUUID();
    const [actor, effective] = [actors[role], typeof age === 'number' ? new Date(Date.now() - age * 60_000).toISOString() : age];
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,$2,$3,'accepted')", [request,actors.learner,actors.tutorProfile]);
    await db.query("INSERT INTO public.lessons VALUES ($1,$2,$3,$4,$5::timestamptz + interval '1 day')",
      [lesson,request,actors.learner,actors.tutorProfile,effective]);
    await db.query('INSERT INTO tnm_private.class_terminations VALUES ($1,$2,$3,$4,$5,$6)',
      [termination,request,actor,role,effective,agreed]);
    return {request,termination,lesson,actor,role};
  }
  const audit = (item: Awaited<ReturnType<typeof incident>>, exempt = false) => db.query(
    'INSERT INTO tnm_private.class_termination_financial_audits(termination_id,exempt) VALUES($1,$2)',
    [item.termination,exempt]);
  const windows = async (role: Role = 'learner') => (await db.query<Window>(`
    SELECT anchor_request_id,to_char(window_opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD HH24:MI:ss') AS opened,
      to_char(window_ends_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD HH24:MI:ss') AS ends,request_ids
    FROM tnm_private.class_termination_discipline_windows($1,$2) ORDER BY window_opened_at
  `,[actors[role],role])).rows;
  const queue = async (item: Awaited<ReturnType<typeof incident>>, verdict: string) => {
    const id = randomUUID();
    await db.query(`INSERT INTO tnm_private.class_appeal_cases(id,request_id,issue_kind,subject_id,lesson_id,
      responsible_account_id,responsible_role,affects_class_totals,resolved_at)
      VALUES($1,$2,'termination',$3,$4,$5,$6,true,clock_timestamp())`,
      [id,item.request,item.termination,item.lesson,item.actor,item.role]);
    await db.query("INSERT INTO tnm_private.class_appeal_decisions VALUES($1,'initial',$2)",[id,verdict]);
    return id;
  };
  const finalize = (id: string) => db.query('UPDATE tnm_private.class_appeal_cases SET finalized_at=clock_timestamp() WHERE id=$1',[id]);
  const active = async (role: Role = 'learner') => (await db.query<{post:boolean;accept:boolean}>(`
    SELECT tnm_private.class_restriction_active($1,true) AS post,tnm_private.class_restriction_active($1,false) AS accept
  `,[actors[role]])).rows[0];

  it('records only proved unilateral events once, warns at five and blocks new obligations at six', async () => {
    const incidents = [];
    for (const age of [20, 30, 40, 50, 60]) {
      const item = await incident(age);
      incidents.push(item);
      if (incidents.length === 5) {
        const rows = (await db.query<{metadata:{window:{violationCount:number}}}>(
          "SELECT metadata FROM public.audit_logs WHERE action='class.termination.discipline.reconciled' AND entity_id=$1",
          [incidents[3].request])).rows;
        expect(rows).toHaveLength(1);
        expect(rows[0].metadata.window.violationCount).toBe(4);
        expect((await db.query('SELECT id FROM public.account_warnings')).rows).toHaveLength(0);
      }
      await audit(item);
    }
    const exempt = await incident(35);
    await audit(exempt,true);
    await audit(await incident(33,'learner',true));
    await incident(22);
    expect((await windows())[0].request_ids).toEqual(incidents.map(item=>item.request).reverse());
    expect((await db.query('SELECT id FROM public.account_warnings')).rows).toHaveLength(1);
    expect(await active()).toEqual({post:false,accept:false});

    const sixth = await incident(19);
    await audit(sixth);
    expect(await active()).toEqual({post:true,accept:true});
    expect(await active('tutor')).toEqual({post:false,accept:false});
    const [entry] = (await db.query<{phase_ends_match:boolean; basis_size:number}>(
      `SELECT (a.ends_at=r.window_ends_at AND p.ends_at=r.window_ends_at) AS phase_ends_match,
        cardinality(r.request_ids) AS basis_size FROM tnm_private.class_termination_discipline_refs r
        JOIN public.account_restrictions a ON a.id=r.accepting_id JOIN public.account_restrictions p ON p.id=r.posting_id`)).rows;
    expect(entry).toEqual({phase_ends_match:true,basis_size:6});
    expect((await db.query('SELECT id FROM public.account_restrictions')).rows).toHaveLength(2);
    expect((await db.query('SELECT id FROM public.account_warnings')).rows).toHaveLength(1);
  });

  it('preserves the original audit while appeal is open, then lifts only affected restrictions and reconciles the warning', async () => {
    const incidents = [];
    for (const age of [60,50,40,30,20,10]) {
      const item = await incident(age);
      incidents.push(item);
      await audit(item);
    }
    const independent = randomUUID();
    await db.query(`INSERT INTO public.account_restrictions(id,user_id,restriction_type,reason,starts_at)
      VALUES($1,$2,'cannot_post_classes','Unrelated basis',clock_timestamp())`,[independent,actors.learner]);
    const appeal = await queue(incidents[5],'termination_exempt');
    expect(await active()).toEqual({post:true,accept:true});
    expect((await windows())[0].request_ids).toHaveLength(6);
    await finalize(appeal);
    expect((await windows())[0].request_ids).toHaveLength(5);
    expect(await active()).toEqual({post:true,accept:false});
    expect((await db.query('SELECT id FROM public.account_restrictions WHERE lifted_at IS NULL')).rows).toEqual([{id:independent}]);
    expect((await db.query('SELECT id FROM public.account_warnings WHERE revoked_at IS NULL')).rows).toHaveLength(1);
    await finalize(await queue(incidents[4],'termination_exempt'));
    expect((await windows())[0].request_ids).toHaveLength(4);
    expect((await db.query('SELECT id FROM public.account_warnings WHERE revoked_at IS NULL')).rows).toHaveLength(0);
    await finalize(appeal);
    expect((await db.query("SELECT action FROM public.audit_logs WHERE action='class.termination.restriction.lifted'")).rows)
      .toHaveLength(1);
  });

  it('uses exclusive clamped month boundaries at the original local hour and resets by role', async () => {
    const anchor = await incident('2024-01-31T02:00:00.000Z');
    const last = await incident('2024-02-29T01:59:59.999Z');
    const next = await incident('2024-02-29T02:00:00.000Z');
    for (const item of [next,last,anchor]) await audit(item);
    await audit(await incident('2025-01-31T02:00:00.000Z','tutor'));
    expect(await windows()).toEqual([
      {anchor_request_id:anchor.request,opened:'2024-01-31 09:00:00',ends:'2024-02-29 09:00:00',request_ids:[anchor.request,last.request]},
      {anchor_request_id:next.request,opened:'2024-02-29 09:00:00',ends:'2024-03-29 09:00:00',request_ids:[next.request]},
    ]);
    expect(await windows('tutor')).toEqual([expect.objectContaining({opened:'2025-01-31 09:00:00',ends:'2025-02-28 09:00:00'})]);
    for (const day of [1,2,3,4]) await audit(await incident(`2024-02-0${day}T02:00:00.000Z`));
    expect((await windows())[0].request_ids).toHaveLength(6);
    expect(await active()).toEqual({post:false,accept:false});
  });

  it('keeps counter storage and all mutation paths away from runtime roles', async () => {
    const result = await db.query<{read:boolean;reconcile:boolean;backdoor:boolean}>(`
      SELECT has_table_privilege('tnm_backend','tnm_private.class_termination_discipline_refs','SELECT') AS read,
        has_function_privilege('tnm_backend','tnm_private.reconcile_class_termination_discipline(uuid,text,uuid)','EXECUTE') AS reconcile,
        has_function_privilege('authenticated','tnm_private.class_termination_discipline_windows(uuid,text)','EXECUTE') AS backdoor
    `);
    expect(result.rows).toEqual([{read:false,reconcile:false,backdoor:false}]);
  });
});
