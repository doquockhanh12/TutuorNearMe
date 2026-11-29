import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');

it('deduplicates verified reports by exact publication revision and keeps Admin review separate from contracts', async () => {
  const db = new PGlite();
  const owner = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  const third = randomUUID();
  const unverified = randomUUID();
  const limited = randomUUID();
  const admin = randomUUID();
  const post = randomUUID();
  const subject = randomUUID();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text DEFAULT 'active',
        identity_verification_status text DEFAULT 'verified');
      CREATE TABLE public.class_posts(
        id uuid PRIMARY KEY,learner_id uuid,title text,learning_goal text,discipline_id uuid,format text DEFAULT 'online',
        status text DEFAULT 'open',moderation_status text DEFAULT 'pending',selected_application_id uuid,
        moderated_at timestamptz,moderated_by uuid,moderation_note text,expires_at timestamptz,
        created_at timestamptz DEFAULT clock_timestamp(),updated_at timestamptz DEFAULT clock_timestamp()
      );
      CREATE TABLE public.class_listing_prices(class_post_id uuid,fee_per_session_minor bigint,currency text);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,
        metadata jsonb,before_data jsonb,after_data jsonb,created_at timestamptz DEFAULT clock_timestamp());
      CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
      CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.updated_at:=now(); RETURN NEW; END $$;
      CREATE TRIGGER class_posts_set_updated_at_trg BEFORE UPDATE ON public.class_posts
        FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
      CREATE TABLE public.core_api_mutation_receipts(operation_kind text CHECK(operation_kind='existing'));
      CREATE TABLE public.class_applications(class_post_id uuid);
      CREATE TABLE public.tutoring_requests(class_post_id uuid);
      CREATE TABLE public.commercial_offers(class_post_id uuid);
      CREATE TABLE public.escrows(class_post_id uuid);
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT EXISTS(SELECT 1 FROM public.users WHERE id::text=current_setting('tnm.actor_user_id',true) AND role='admin') $$;
      CREATE TABLE tnm_private.fixture_sessions(id uuid,account_id uuid,access_scope text);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid) RETURNS TABLE(account_id uuid,role text)
        LANGUAGE sql STABLE AS $$ SELECT s.account_id,u.role FROM tnm_private.fixture_sessions s
          JOIN public.users u ON u.id=s.account_id WHERE s.id=p_session $$;
      CREATE FUNCTION tnm_private.auth_v5_session_access_scope(p_session uuid) RETURNS text LANGUAGE sql STABLE AS $$
        SELECT access_scope FROM tnm_private.fixture_sessions WHERE id=p_session $$;
    `);
    const actors = new Map([
      [owner,'learner'], [first,'tutor'], [second,'learner'], [third,'tutor'],
      [unverified,'learner'], [limited,'tutor'], [admin,'admin'],
    ]);
    const sessions = new Map<string,string>();
    for (const [actor,role] of actors) {
      const session=randomUUID();
      sessions.set(actor,session);
      await db.query('INSERT INTO public.users(id,role,identity_verification_status) VALUES($1,$2,$3)',
        [actor,role,actor===unverified?'unverified':'verified']);
      await db.query('INSERT INTO tnm_private.fixture_sessions VALUES($1,$2,$3)',
        [session,actor,actor===limited?'limited':'business']);
    }
    for (const file of [
      '20261128031934_class_post_moderation_queue.sql',
      '20261128032617_class_post_owner_revision_requeue.sql',
      '20261129116000_class_post_automatic_moderation.sql',
      '20261129118000_match_pending_class_post_duplicates.sql',
      '20261129120000_class_post_revision_reports.sql',
    ]) await db.exec(migration(file));

    const as = <T>(actor:string,sql:string,args:unknown[]) => db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)",[actor]);
      return (await tx.query<{ result:T }>(sql,args)).rows[0]?.result;
    });
    const report = (actor:string,revision:string,op=randomUUID(),session=sessions.get(actor)) =>
      as<{classId:string;revision:string;state:string}>(actor,
        'SELECT tnm_private.report_class_post_revision($1,$2,$3,$4,$5) result',[actor,session,post,revision,op]);
    type Review = {
      revision:string; queued_at:string|null; public_revision:string; reported_revision:string|null;
      moderation_status:string; status:string; risk_codes:string[]; error?:string;
      reported_content:{title:string;learning_goal:string}|null;
    };
    const read = () => as<Review>(admin,'SELECT tnm_private.admin_class_post_moderation($1,NULL,1,0) result',[admin]);
    const decision = (action:string,revision:string) => as<Review>(admin,
      'SELECT tnm_private.admin_decide_class_post_moderation($1,$2,$3,$4,$5) result',
      [admin,post,action,revision,'Đã rà căn cứ báo cáo theo phiên bản.']);
    await db.query('INSERT INTO public.class_posts(id,learner_id,title,learning_goal,discipline_id,public_content_revision) VALUES($1,$2,$3,$4,$5,999)',
      [post,owner,'Luyện toán','Ôn bài toán số nguyên',subject]);
    await db.query("INSERT INTO public.class_listing_prices VALUES($1,90000,'VND')",[post]);
    await as(owner,'SELECT tnm_private.screen_class_post_publication($1,$2,true) result',[owner,post]);

    const firstOperation = randomUUID();
    await expect(report(owner,'1')).rejects.toMatchObject({code:'RP002'});
    await expect(report(unverified,'1')).rejects.toMatchObject({code:'RP002'});
    await expect(report(limited,'1')).rejects.toMatchObject({code:'RP002'});
    await expect(report(first,'1',randomUUID(),sessions.get(second))).rejects.toMatchObject({code:'RP002'});
    await expect(report(first,'99999999999999999999')).rejects.toMatchObject({code:'RP009'});
    await expect(report(first,'1',firstOperation)).resolves.toEqual({classId:post,revision:'1',state:'queued'});
    const firstReview = await read();
    expect(firstReview).toMatchObject({moderation_status:'approved',public_revision:'1',
      reported_revision:'1',risk_codes:['REPORTED_REVISION']});
    await expect(report(first,'1',firstOperation)).resolves.toMatchObject({state:'queued'});
    await expect(report(first,'1')).resolves.toMatchObject({state:'queued'});
    await expect(report(first,'2',firstOperation)).rejects.toMatchObject({code:'RP009'});
    expect(await read()).toEqual(firstReview);

    await expect(decision('approve',firstReview.revision)).resolves.toMatchObject({moderation_status:'approved',queued_at:null});
    await expect(read()).resolves.toBeUndefined();
    await expect(report(second,'1')).resolves.toMatchObject({state:'queued'});
    const reopened = await read();
    await expect(report(third,'1')).resolves.toMatchObject({state:'hidden'});
    const hidden = await read();
    expect(hidden).toMatchObject({moderation_status:'pending',queued_at:reopened.queued_at,public_revision:'1'});
    await expect(decision('approve',reopened.revision)).resolves.toEqual({error:'conflict'});
    await expect(report(first,'1',firstOperation)).resolves.toMatchObject({state:'queued'});

    await as(owner,'SELECT tnm_private.edit_owned_class_post_text($1,$2,$3,$4) result',
      [owner,post,'Luyện đại số','Ôn biểu thức số nguyên']);
    const edited = await read();
    expect(edited).toMatchObject({moderation_status:'pending',public_revision:'2',reported_revision:'1',
      queued_at:hidden.queued_at,reported_content:{title:'Luyện toán',learning_goal:'Ôn bài toán số nguyên'}});
    await expect(report(second,'1')).rejects.toMatchObject({code:'RP009'});
    await expect(report(first,'1',firstOperation)).resolves.toMatchObject({state:'queued'});
    await expect(decision('approve',edited.revision)).resolves.toMatchObject({moderation_status:'approved',queued_at:null});
    await expect(report(first,'2')).resolves.toMatchObject({state:'queued'});
    const selected = randomUUID();
    await db.query('INSERT INTO public.tutoring_requests(class_post_id) VALUES($1)',[post]);
    await db.query("UPDATE public.class_posts SET status='matched',selected_application_id=$1 WHERE id=$2",[selected,post]);
    const matched = await read();
    await expect(decision('flag',matched.revision)).resolves.toMatchObject({status:'matched',moderation_status:'pending'});
    expect((await db.query('SELECT status,selected_application_id FROM public.class_posts WHERE id=$1',[post])).rows)
      .toEqual([{status:'matched',selected_application_id:selected}]);
    expect((await db.query('SELECT class_post_id FROM public.tutoring_requests')).rows).toEqual([{class_post_id:post}]);
    expect((await db.query("SELECT count(*)::int n FROM public.audit_logs WHERE action='class_post.revision_reported'")).rows)
      .toEqual([{n:4}]);
    expect((await db.query("SELECT DISTINCT recipient_id,type FROM public.notifications")).rows)
      .toEqual([{recipient_id:owner,type:'class_post_report_review'}]);
    expect((await db.query("SELECT count(*)::int n FROM public.notifications")).rows).toEqual([{n:4}]);
    expect((await db.query(`
      SELECT has_function_privilege('anon','tnm_private.report_class_post_revision(uuid,uuid,uuid,text,uuid)','EXECUTE') AS anon_rpc,
        has_function_privilege('tnm_backend','tnm_private.report_class_post_revision(uuid,uuid,uuid,text,uuid)','EXECUTE') AS backend_rpc,
        has_table_privilege('tnm_backend','tnm_private.class_post_revision_reports','SELECT') AS backend_table
    `)).rows).toEqual([{anon_rpc:false,backend_rpc:true,backend_table:false}]);
  } finally {
    await db.close();
  }
},20_000);
