import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const id = (n: number) => `61000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [admin, learner, math, art, grade2, grade7, post, offering, request] = Array.from({ length: 9 }, (_, i) => id(i + 1));
const sourceRef = 'https://chinhphu.vn/?classid=2629&docid=217950&pageid=27160';

describe('catalog authority for primary curriculum', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private; GRANT USAGE ON SCHEMA tnm_private TO tnm_backend,authenticated;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text);
      CREATE TABLE public.disciplines(id uuid PRIMARY KEY,name text,slug text,is_active boolean DEFAULT true,sort_order integer DEFAULT 0);
      CREATE TABLE public.education_levels(id uuid PRIMARY KEY,code text);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
      CREATE TABLE public.core_api_mutation_receipts(operation_kind text,CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK (operation_kind='prior'));
      CREATE TABLE public.class_posts(id uuid PRIMARY KEY,discipline_id uuid,learner_id uuid,education_level_id uuid,title text,learning_goal text,
        status text DEFAULT 'open',moderation_status text DEFAULT 'pending');
      CREATE TABLE public.class_post_education_levels(class_post_id uuid,education_level_id uuid);
      CREATE TABLE public.tutor_offerings(id uuid PRIMARY KEY,discipline_id uuid,status text);
      CREATE TABLE public.tutor_offering_education_levels(offering_id uuid,education_level_id uuid);
      CREATE TABLE public.class_applications(id uuid PRIMARY KEY,class_post_id uuid,status text);
      CREATE TABLE public.tutoring_requests(id uuid PRIMARY KEY,discipline_id uuid,learner_id uuid,status text);
      CREATE TABLE public.request_levels(request_id uuid,education_level_id uuid);
      CREATE TABLE tnm_private.request_tuition_reservations(request_id uuid);
      CREATE TABLE tnm_private.class_renewal_proposals(original_request_id uuid,accepted_at timestamptz);
      CREATE TABLE tnm_private.learner_student_profiles(account_id uuid PRIMARY KEY,education_level_id uuid);
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql AS $$
        SELECT EXISTS(SELECT 1 FROM public.users WHERE id::text=current_setting('tnm.actor_user_id',true) AND role='admin');
      $$;
      CREATE FUNCTION tnm_private.scheduling_batch_snapshot_v4(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$
        SELECT coalesce(jsonb_agg(r.data || jsonb_build_object(
      'platformFeeBps',f.platform_fee_bps,
      'contractValid',coalesce((r.data->>'contractValid')::boolean,false)
        )),'[]'::jsonb)
        FROM (SELECT jsonb_build_object('id',$1,'contractValid',true) AS data) r CROSS JOIN (SELECT 1000 AS platform_fee_bps) f;
      $$;`);
    await db.query("INSERT INTO public.users VALUES ($1,'admin'),($2,'learner')", [admin, learner]);
    await db.query("INSERT INTO public.disciplines(id,name,slug) VALUES ($1,'Toán','math'),($2,'Nghệ thuật','art')", [math, art]);
    await db.query("INSERT INTO public.education_levels VALUES ($1,'GRADE_2'),($2,'GRADE_7')", [grade2, grade7]);
    await db.exec(readFileSync(new URL('../../../../supabase/migrations/20261129113000_education_content_classification.sql', import.meta.url),'utf8'));
  },60000);

  afterAll(async () => { await db?.close(); });

  async function classify(subject: string, revision: number, classification: string, actor = admin) {
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[actor]);
    return (await db.query<{data:object}>(`SELECT tnm_private.admin_education_content_update($1,$2,$3,$4,$5,
      'Nguồn hợp lệ đã được đối chiếu.',gen_random_uuid()) AS data`,[actor,subject,revision,classification,sourceRef])).rows[0].data;
  }

  it('blocks unknown primary content and captures only versioned Admin classification with audit', async () => {
    await expect(db.query("INSERT INTO public.class_posts(id,discipline_id,learner_id,education_level_id) VALUES ($1,$2,$3,$4)",
      [post, math, learner, grade2])).rejects.toMatchObject({ code:'TE007' });
    await expect(classify(math,0,'arts',learner)).rejects.toMatchObject({ code:'42501' });
    expect(await classify(math,0,'general_curriculum')).toMatchObject({ revision:1, classification:'general_curriculum' });
    expect(await classify(art,0,'arts')).toMatchObject({ revision:1 });
    await expect(classify(math,0,'arts')).rejects.toMatchObject({ code:'40001' });
    expect((await db.query('SELECT action FROM public.audit_logs')).rows).toHaveLength(2);
  });

  it('allows an exemption and draft, rejects an active mixed-grade curriculum and trusts the actual Learner grade', async () => {
    await db.query("INSERT INTO public.class_posts(id,discipline_id,learner_id,education_level_id) VALUES ($1,$2,$3,$4)", [post,art,learner,grade2]);
    await db.query("INSERT INTO public.tutor_offerings VALUES ($1,$2,'draft')", [offering, math]);
    await db.query('INSERT INTO public.tutor_offering_education_levels VALUES ($1,$2),($1,$3)',[offering,grade7,grade2]);
    await expect(db.query("UPDATE public.tutor_offerings SET status='active' WHERE id=$1",[offering])).rejects.toMatchObject({ code:'TE006' });
    await db.query('INSERT INTO tnm_private.learner_student_profiles VALUES ($1,$2)',[learner,grade2]);
    await expect(db.query("INSERT INTO public.tutoring_requests VALUES ($1,$2,$3,'pending')",[request,math,learner])).rejects.toMatchObject({ code:'TE006' });
    await db.query('DELETE FROM tnm_private.learner_student_profiles WHERE account_id=$1',[learner]);
  });

  it('rechecks after reclassification at application, reserve, prefilter and BIND without retroactive write guards on accepted history', async () => {
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,$2,$3,'pending')",[request,art,learner]);
    await db.query('INSERT INTO public.request_levels VALUES ($1,$2)',[request,grade2]);
    await db.query('INSERT INTO tnm_private.request_tuition_reservations VALUES($1)',[request]);
    await db.query('INSERT INTO tnm_private.class_renewal_proposals VALUES($1,NULL)',[request]);
    await db.query("INSERT INTO public.tutoring_requests VALUES ($1,$2,$3,'accepted')",[id(11),art,learner]);
    await classify(art,1,'general_curriculum');
    await expect(db.query("INSERT INTO public.class_applications VALUES ($1,$2,'submitted')",[id(13),post])).rejects.toMatchObject({ code:'TE006' });
    await expect(db.query("UPDATE public.class_posts SET moderation_status='approved' WHERE id=$1",[post])).rejects.toMatchObject({ code:'TE006' });
    await expect(db.query('UPDATE tnm_private.class_renewal_proposals SET accepted_at=clock_timestamp() WHERE original_request_id=$1',[request]))
      .rejects.toMatchObject({ code:'TE006' });
    await expect(db.query('INSERT INTO tnm_private.request_tuition_reservations VALUES($1)',[request])).rejects.toMatchObject({ code:'TE006' });
    await expect(db.query("UPDATE public.tutoring_requests SET status='accepted' WHERE id=$1",[request])).rejects.toMatchObject({code:'TE006'});
    const snap = await db.query('SELECT tnm_private.scheduling_batch_snapshot_v4($1,NULL) AS data',[request]);
    expect(snap.rows).toMatchObject([{data:[{id:request,contractValid:false}]}]);
    expect((await db.query('SELECT status FROM public.tutoring_requests WHERE id=$1',[id(11)])).rows).toEqual([{status:'accepted'}]);
  });
});
