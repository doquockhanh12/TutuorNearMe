import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const base = read('20261129116000_class_post_automatic_moderation.sql');
const sharedScreen = base.slice(base.indexOf('CREATE TABLE'), base.indexOf('CREATE FUNCTION tnm_private.screen_class_post_publication'));
const originalGuard = read('20261012222944_phase12_offerings_conversations_lessons.sql')
  .match(/CREATE FUNCTION tnm_private\.phase12_guard_offering\(\)[^]*?END \$guard\$;/)?.[0];

it('guards Offering publication and resolves revision-bound reports without changing existing contracts', async () => {
  const db = new PGlite();
  const [tutor,admin,profile,subject,grade,clean,risky,sibling,learner,secondLearner,thirdLearner,learnerSession,
    secondSession,thirdSession,restrictedSession,tutorSession] = Array.from({ length: 16 }, randomUUID);
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend, authenticated;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text,identity_verification_status text);
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid,moderation_status text);
      CREATE TABLE public.disciplines(id uuid PRIMARY KEY,is_active boolean,level_scheme text);
      CREATE TABLE public.education_levels(id uuid PRIMARY KEY,is_active boolean,is_selectable boolean);
      CREATE TABLE public.skill_levels(id uuid PRIMARY KEY,is_active boolean);
      CREATE TABLE public.tutor_offerings(id uuid PRIMARY KEY,tutor_id uuid,discipline_id uuid,title text,description text,
        session_minutes int,status text DEFAULT 'draft',updated_at timestamptz DEFAULT clock_timestamp());
      CREATE TABLE public.class_listing_prices(tutor_offering_id uuid,fee_per_session_minor bigint,currency text);
      CREATE TABLE public.tutor_offering_formats(offering_id uuid);
      CREATE TABLE public.tutor_offering_education_levels(offering_id uuid,education_level_id uuid);
      CREATE TABLE public.tutor_offering_skill_levels(offering_id uuid,skill_level_id uuid);
      CREATE TABLE tnm_private.offering_schedule_proposals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),offering_id uuid,
        weekday smallint,starts_local time,timezone text,retired_at timestamptz);
      CREATE TABLE tnm_private.tutor_occupations(tutor_id uuid,kind text,school_id uuid,assigned_subjects text[],
        major text,expertise text,occupation_name text,workplace_name text,revision int);
      CREATE TABLE tnm_private.school_catalog(id uuid,school_levels text[],status text,school_name text,revision int,school_type text);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,before_data jsonb,after_data jsonb,
        metadata jsonb,created_at timestamptz DEFAULT clock_timestamp());
      CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
      CREATE TABLE public.core_api_mutation_receipts(operation_kind text CHECK(operation_kind='existing'));
      CREATE TABLE public.fixture_contracts(offering_id uuid,status text);
      CREATE TABLE tnm_private.fixture_sessions(session_id uuid,account_id uuid,role text,access_scope text);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid) RETURNS TABLE(account_id uuid,role text)
      LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT s.account_id,s.role FROM tnm_private.fixture_sessions s WHERE s.session_id=p_session
      $$;
      CREATE FUNCTION tnm_private.auth_v5_session_access_scope(p_session uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT s.access_scope FROM tnm_private.fixture_sessions s WHERE s.session_id=p_session
      $$;
      CREATE FUNCTION tnm_private.lock_class_legal_reference_data() RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
      CREATE FUNCTION tnm_private.assert_class_party_onboarding(uuid,text,timestamptz) RETURNS void LANGUAGE plpgsql AS $$
      BEGIN IF current_setting('fixture.onboarding',true)='blocked' THEN RAISE EXCEPTION USING ERRCODE='TE006'; END IF; END $$;
      CREATE FUNCTION tnm_private.assert_class_education_content(uuid,uuid[],uuid) RETURNS void
      LANGUAGE plpgsql AS $$ BEGIN IF current_setting('fixture.curriculum',true)='blocked' THEN RAISE EXCEPTION USING ERRCODE='TE008'; END IF; END $$;
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT EXISTS (SELECT 1 FROM public.users WHERE id::text=current_setting('tnm.actor_user_id',true) AND role='admin')
      $$;
      CREATE FUNCTION public.touch_offering() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.updated_at:=clock_timestamp(); RETURN NEW; END $$;
      CREATE TRIGGER zz_touch_offering BEFORE UPDATE ON public.tutor_offerings FOR EACH ROW EXECUTE FUNCTION public.touch_offering();
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO tnm_backend;
      GRANT UPDATE(status) ON public.tutor_offerings TO tnm_backend;
      INSERT INTO public.users VALUES ('${tutor}','tutor','active','verified'),('${admin}','admin','active','verified'),
        ('${learner}','learner','active','verified'),('${secondLearner}','learner','active','verified'),('${thirdLearner}','learner','active','verified');
      INSERT INTO tnm_private.fixture_sessions VALUES ('${learnerSession}','${learner}','learner','business'),
        ('${secondSession}','${secondLearner}','learner','business'),('${thirdSession}','${thirdLearner}','learner','business'),
        ('${restrictedSession}','${learner}','learner','limited'),('${tutorSession}','${tutor}','tutor','business');
      INSERT INTO public.tutor_profiles VALUES ('${profile}','${tutor}','approved');
      INSERT INTO public.disciplines VALUES ('${subject}',true,'academic');
      INSERT INTO public.education_levels VALUES ('${grade}',true,true);
      INSERT INTO tnm_private.tutor_occupations VALUES ('${profile}','other',NULL,NULL,NULL,NULL,'Tutor','Studio',1);
      INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes) VALUES
        ('${clean}','${profile}','${subject}','Math','Study algebra',45),
        ('${risky}','${profile}','${subject}','History','Nhắn qua Zalo',45),
        ('${sibling}','${profile}','${subject}','Ｈistory!','nhắn qua, Zalo',45);
      INSERT INTO public.class_listing_prices SELECT id,200000,'VND' FROM public.tutor_offerings;
      INSERT INTO public.tutor_offering_formats SELECT id FROM public.tutor_offerings;
      INSERT INTO public.tutor_offering_education_levels SELECT id,'${grade}' FROM public.tutor_offerings;
      INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone)
        SELECT id,1,'09:00','Asia/Ho_Chi_Minh' FROM public.tutor_offerings;
      INSERT INTO public.fixture_contracts VALUES ('${clean}','accepted');
    `);
    await db.exec(read('20261127095713_tutor_occupation_offering_readiness.sql'));
    expect(originalGuard).toBeTruthy();
    await db.exec(originalGuard!);
    await db.exec('CREATE TRIGGER phase12_offering_guard BEFORE INSERT OR UPDATE ON public.tutor_offerings FOR EACH ROW EXECUTE FUNCTION tnm_private.phase12_guard_offering()');
    await db.exec(sharedScreen);
    await db.exec(read('20261129119000_offering_publication_moderation.sql'));
    type State = {status:string; moderation_status:string; revision:string; queued_at:string; overdue:boolean; risk_codes:string[];
      reported_revision?:string; reported_content?:{title:string;description:string}; state?:string};
    const as = (actor: string, sql: string, args: unknown[]) => db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)", [actor]);
      return (await tx.query<{ result:State }>(sql,args)).rows[0]?.result;
    });
    const screen = (id: string,actor=tutor) => as(actor,'SELECT tnm_private.screen_offering_publication($1,$2) result',[actor,id]);
    const activate = (id: string) => as(tutor,"UPDATE public.tutor_offerings SET status='active' WHERE id=$1 RETURNING to_jsonb(status) result",[id]);
    const detail = (id: string) => as(admin,'SELECT tnm_private.admin_offering_moderation($1,$2,1,0) result',[admin,id]);
    const decide = (id: string, action: string, revision: string) => as(admin,
      'SELECT tnm_private.admin_decide_offering_moderation($1,$2,$3,$4,$5) result',
      [admin,id,action,revision,'Documented review finding for staging fixture']);
    await expect(activate(clean)).rejects.toMatchObject({code:'23514'});
    expect(await screen(clean)).toMatchObject({moderation_status:'approved'});
    await activate(clean);
    expect(await detail(clean)).toMatchObject({status:'active',moderation_status:'approved'});
    await expect(screen(risky,admin)).rejects.toMatchObject({code:'42501'});
    expect(await screen(risky)).toMatchObject({moderation_status:'pending'});
    expect(await screen(sibling)).toMatchObject({moderation_status:'pending'});
    expect((await detail(sibling))?.risk_codes).toContain('DUPLICATE_ACTIVE_LISTING');
    await db.query("UPDATE tnm_private.offering_publication_moderation SET queued_at=clock_timestamp()-interval '25 hours' WHERE offering_id=$1",[risky]);
    const pending = (await detail(risky))!;
    expect(pending).toMatchObject({overdue:true,status:'draft',moderation_status:'pending',risk_codes:['EXTERNAL_TRANSACTION']});
    await expect(activate(risky)).rejects.toMatchObject({code:'23514'});
    await db.exec("SET fixture.onboarding='blocked'");
    await expect(decide(risky,'approve',pending.revision)).rejects.toMatchObject({code:'TE006'});
    await db.exec("RESET fixture.onboarding; SET fixture.curriculum='blocked'");
    await expect(decide(risky,'approve',pending.revision)).rejects.toMatchObject({code:'TE008'});
    await db.exec('RESET fixture.curriculum');
    await db.query("INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone) VALUES ($1,7,'23:50','Asia/Ho_Chi_Minh'),($1,1,'00:10','Asia/Ho_Chi_Minh')",[risky]);
    await expect(decide(risky,'approve',pending.revision)).rejects.toMatchObject({code:'23514'});
    await db.query("DELETE FROM tnm_private.offering_schedule_proposals WHERE offering_id=$1 AND starts_local<>'09:00'",[risky]);
    expect(await decide(risky,'approve',pending.revision)).toMatchObject({status:'active',moderation_status:'approved'});
    const prior = (await detail(clean))!;
    expect(await decide(clean,'flag',prior.revision)).toMatchObject({status:'paused',moderation_status:'pending'});
    expect((await db.query('SELECT status FROM public.fixture_contracts WHERE offering_id=$1',[clean])).rows).toEqual([{status:'accepted'}]);
    expect(await decide(clean,'approve',prior.revision)).toMatchObject({error:'conflict'});
    expect(await decide(clean,'approve',(await detail(clean))!.revision)).toMatchObject({status:'active',moderation_status:'approved'});
    await expect(db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE authenticated');
      await tx.query('SELECT tnm_private.admin_offering_moderation($1,NULL,1,0)',[admin]);
    })).rejects.toMatchObject({code:'42501'});

    await db.exec(read('20261129121000_offering_revision_reports.sql'));
    const report = (actor: string, session: string, operation: string, revision='1', id=clean, tutorProfile=profile) => as(actor,
      'SELECT tnm_private.report_offering_revision($1,$2,$3,$4,$5,$6) result',[actor,session,tutorProfile,id,revision,operation]);
    const firstOperation = randomUUID();
    await expect(report(tutor,tutorSession,randomUUID())).rejects.toMatchObject({code:'RP002'});
    await expect(report(learner,restrictedSession,randomUUID())).rejects.toMatchObject({code:'RP002'});
    await expect(report(learner,secondSession,randomUUID())).rejects.toMatchObject({code:'RP002'});
    await expect(report(learner,learnerSession,randomUUID(),'2')).rejects.toMatchObject({code:'RP009'});
    await expect(report(learner,learnerSession,randomUUID(),'1',clean,randomUUID())).rejects.toMatchObject({code:'RP004'});
    const updatedBefore = (await db.query('SELECT updated_at FROM public.tutor_offerings WHERE id=$1',[clean])).rows;
    const oldReview = (await detail(clean))!.revision;
    expect(await report(learner,learnerSession,firstOperation)).toEqual({offeringId:clean,revision:'1',state:'queued'});
    expect((await db.query('SELECT updated_at FROM public.tutor_offerings WHERE id=$1',[clean])).rows).toEqual(updatedBefore);
    expect(await report(learner,learnerSession,randomUUID())).toMatchObject({state:'queued'});
    await expect(report(learner,learnerSession,firstOperation,'2')).rejects.toMatchObject({code:'RP009'});
    const firstCase = (await detail(clean))!;
    expect(firstCase).toMatchObject({status:'active',moderation_status:'approved',public_revision:'1',reported_revision:'1',
      reported_content:{title:'Math',description:'Study algebra'},risk_codes:['REPORTED_REVISION']});
    expect(await decide(clean,'approve',oldReview)).toMatchObject({error:'conflict'});
    await db.query("UPDATE tnm_private.offering_report_cases SET queued_at=clock_timestamp()-interval '25 hours' WHERE offering_id=$1",[clean]);
    expect(await as(admin,'SELECT result FROM tnm_private.admin_offering_moderation($1,NULL,1,0) AS q(result)',[admin]))
      .toMatchObject({id:clean,status:'active',overdue:true,reported_revision:'1'});
    const secondOperation = randomUUID();
    expect(await report(secondLearner,secondSession,secondOperation)).toMatchObject({state:'hidden'});
    const paused = (await detail(clean))!;
    expect(paused).toMatchObject({status:'paused',moderation_status:'pending',overdue:true,reported_revision:'1'});
    expect(await report(learner,learnerSession,firstOperation)).toMatchObject({state:'queued'});
    expect(await report(secondLearner,secondSession,secondOperation)).toMatchObject({state:'hidden'});
    await expect(report(thirdLearner,thirdSession,randomUUID())).rejects.toMatchObject({code:'RP009'});
    expect(await decide(clean,'approve',firstCase.revision)).toMatchObject({error:'conflict'});
    expect(await decide(clean,'approve',paused.revision)).toMatchObject({status:'active',reported_revision:null});
    expect(await report(thirdLearner,thirdSession,randomUUID())).toMatchObject({state:'queued'});
    const nextCase = (await detail(clean))!;
    const beforeDismissal = (await db.query('SELECT updated_at FROM public.tutor_offerings WHERE id=$1',[clean])).rows;
    expect(await decide(clean,'approve',nextCase.revision)).toMatchObject({status:'active',reported_revision:null});
    expect((await db.query('SELECT updated_at FROM public.tutor_offerings WHERE id=$1',[clean])).rows).toEqual(beforeDismissal);
    expect((await db.query('SELECT status FROM public.fixture_contracts WHERE offering_id=$1',[clean])).rows).toEqual([{status:'accepted'}]);
    expect((await db.query("SELECT COUNT(*)::int AS count FROM tnm_private.offering_revision_reports WHERE offering_id=$1",[clean])).rows)
      .toEqual([{count:3}]);

    await db.exec(read('20261129122000_paused_offering_public_content_revision.sql'));
    const correct = (id: string, patch: Record<string, unknown>, actor=tutor) => as(actor,
      'SELECT tnm_private.edit_paused_offering_public_content($1,$2,$3) result',[actor,id,patch]);
    const resubmit = (id: string) => as(tutor,
      'SELECT tnm_private.resubmit_paused_offering_public_content($1,$2) result',[tutor,id]);
    const reportedOffering = risky;
    const originalOperation = randomUUID();
    await report(learner,learnerSession,originalOperation,'1',reportedOffering);
    await report(secondLearner,secondSession,randomUUID(),'1',reportedOffering);
    const reportBeforeEdit = (await detail(reportedOffering))!;
    const commercialTerms = (id: string) => db.query(`SELECT o.discipline_id,o.session_minutes,p.fee_per_session_minor,p.currency,
        (SELECT jsonb_agg(s ORDER BY s.id) FROM tnm_private.offering_schedule_proposals s WHERE s.offering_id=o.id) AS slots
      FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id WHERE o.id=$1`,[id]);
    const originalTerms = (await commercialTerms(reportedOffering)).rows;
    await expect(correct(reportedOffering,{title:'Falsely authorized'},learner)).rejects.toMatchObject({code:'42501'});
    await expect(correct(reportedOffering,{title:'Revised History',sessionMinutes:90})).rejects.toMatchObject({code:'22023'});
    await expect(resubmit(reportedOffering)).rejects.toMatchObject({code:'23514'});
    expect(await correct(reportedOffering,{title:'Revised History',description:'Study primary sources'})).toMatchObject({status:'paused'});
    expect(await decide(reportedOffering,'approve',reportBeforeEdit.revision)).toMatchObject({error:'conflict'});
    expect(await resubmit(reportedOffering)).toMatchObject({status:'paused',moderation_status:'pending'});
    expect(await resubmit(reportedOffering)).toMatchObject({status:'paused',moderation_status:'pending'});
    const corrected = (await detail(reportedOffering))!;
    expect(corrected).toMatchObject({public_revision:'2',reported_revision:'1',queued_at:reportBeforeEdit.queued_at,
      reported_content:{title:'History',description:'Nhắn qua Zalo'}});
    expect(await decide(reportedOffering,'approve',corrected.revision)).toMatchObject({status:'active',public_revision:'2',reported_revision:null});
    expect(await report(learner,learnerSession,originalOperation,'1',reportedOffering)).toMatchObject({state:'queued'});
    await expect(report(thirdLearner,thirdSession,randomUUID(),'1',reportedOffering)).rejects.toMatchObject({code:'RP009'});
    expect((await commercialTerms(reportedOffering)).rows).toEqual(originalTerms);

    await report(learner,learnerSession,randomUUID(),'2',reportedOffering);
    await report(secondLearner,secondSession,randomUUID(),'2',reportedOffering);
    await correct(reportedOffering,{description:'Review the original sources'});
    const edited = (await detail(reportedOffering))!;
    expect(await decide(reportedOffering,'approve',edited.revision))
      .toMatchObject({status:'paused',moderation_status:'pending',public_revision:'3',reported_revision:null});
    expect(await resubmit(reportedOffering)).toMatchObject({status:'active',moderation_status:'approved'});

    expect(await decide(clean,'flag',(await detail(clean))!.revision)).toMatchObject({status:'paused',moderation_status:'pending'});
    const beforeManualEdit = (await detail(clean))!;
    await correct(clean,{description:'Review applied algebra'});
    expect(await decide(clean,'approve',(await detail(clean))!.revision)).toMatchObject({error:'conflict'});
    expect(await resubmit(clean)).toMatchObject({status:'paused',moderation_status:'pending'});
    const manualHeld = (await detail(clean))!;
    expect(manualHeld.queued_at).toBe(beforeManualEdit.queued_at);
    expect(await decide(clean,'reject',manualHeld.revision)).toMatchObject({status:'paused',moderation_status:'rejected'});
    await correct(clean,{description:'Practice equations and examples'});
    expect(await resubmit(clean)).toMatchObject({status:'active',moderation_status:'approved'});
  } finally { await db.close(); }
}, 60_000);
