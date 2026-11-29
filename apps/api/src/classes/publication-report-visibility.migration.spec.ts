import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');

const productionBody = (name: string, fn: string) => {
  const sql = migration(name);
  const start = sql.indexOf(`CREATE FUNCTION tnm_private.${fn}(`);
  const end = sql.indexOf('END $$;', start);
  if (start < 0 || end < 0) throw new Error(`Cannot locate production report function ${fn}`);
  return sql.slice(start, end + 'END $$;'.length);
};

it('privately rejects new undiscoverable targets while preserving exact report replay and public revision conflicts', async () => {
  const db = new PGlite();
  const [learner, tutor, firstActor, secondActor, subject, tutorProfile, post, pending, offering, draft, missing] =
    Array.from({ length: 11 }, () => randomUUID());
  const actorSessions = new Map<string, string>([learner, tutor, firstActor, secondActor].map(id => [id, randomUUID()]));
  try {
    await db.exec(`
      CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY,role text,status text DEFAULT 'active',
        identity_verification_status text DEFAULT 'verified');
      CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid,moderation_status text);
      CREATE TABLE public.disciplines(id uuid PRIMARY KEY,is_active boolean);
      CREATE TABLE public.class_posts(id uuid PRIMARY KEY,learner_id uuid,title text,learning_goal text,
        status text DEFAULT 'open',moderation_status text DEFAULT 'pending',public_content_revision bigint DEFAULT 1,
        expires_at timestamptz,moderated_by uuid,moderated_at timestamptz,moderation_note text,
        updated_at timestamptz DEFAULT clock_timestamp());
      CREATE TABLE public.tutor_offerings(id uuid PRIMARY KEY,tutor_id uuid,discipline_id uuid,title text,description text,
        status text DEFAULT 'draft',public_content_revision bigint DEFAULT 1,updated_at timestamptz DEFAULT clock_timestamp());
      CREATE TABLE public.class_listing_prices(class_post_id uuid,tutor_offering_id uuid,currency text,fee_per_session_minor bigint);
      CREATE TABLE public.notifications(recipient_id uuid,type text,title text,body text);
      CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,after_data jsonb,metadata jsonb,created_at timestamptz);
      CREATE TABLE tnm_private.class_post_moderation_queue(class_post_id uuid PRIMARY KEY,queued_at timestamptz,reported_revision bigint);
      CREATE TABLE tnm_private.class_post_revision_reports(class_post_id uuid,public_revision bigint,actor_id uuid,reported_at timestamptz,
        reported_title text,reported_learning_goal text,result_state text,PRIMARY KEY(class_post_id,public_revision,actor_id));
      CREATE TABLE tnm_private.class_post_report_operations(actor_id uuid,operation_id uuid,class_post_id uuid,public_revision bigint,
        PRIMARY KEY(actor_id,operation_id));
      CREATE TABLE tnm_private.offering_publication_moderation(offering_id uuid PRIMARY KEY,revision bigint,status text,
        queued_at timestamptz,decided_by uuid,decided_at timestamptz,note text);
      CREATE TABLE tnm_private.offering_report_cases(offering_id uuid PRIMARY KEY,public_revision bigint,admin_revision bigint,queued_at timestamptz);
      CREATE TABLE tnm_private.offering_revision_reports(offering_id uuid,public_revision bigint,actor_id uuid,reported_at timestamptz,
        reported_title text,reported_description text,result_state text,PRIMARY KEY(offering_id,public_revision,actor_id));
      CREATE TABLE tnm_private.offering_report_operations(actor_id uuid,operation_id uuid,offering_id uuid,public_revision bigint,
        PRIMARY KEY(actor_id,operation_id));
      CREATE TABLE tnm_private.sessions(id uuid,account_id uuid);
      CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid) RETURNS TABLE(account_id uuid,role text)
        LANGUAGE sql STABLE AS $$ SELECT s.account_id,u.role FROM tnm_private.sessions s
          JOIN public.users u ON u.id=s.account_id WHERE s.id=p_session $$;
      CREATE FUNCTION tnm_private.auth_v5_session_access_scope(uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'business'::text $$;
    `);
    for (const [actor,session] of actorSessions) {
      await db.query('INSERT INTO public.users(id,role) VALUES($1,$2)',[actor,actor===tutor?'tutor':'learner']);
      await db.query('INSERT INTO tnm_private.sessions VALUES($1,$2)',[session,actor]);
    }
    await db.query("INSERT INTO public.tutor_profiles VALUES($1,$2,'approved')",[tutorProfile,tutor]);
    await db.query('INSERT INTO public.disciplines VALUES($1,true)',[subject]);
    await db.query(`INSERT INTO public.class_posts(id,learner_id,title,learning_goal,moderation_status) VALUES
      ($1,$2,'Algebra','Practice equations','approved'),($3,$2,'Geometry','Study area','pending')`,[post,learner,pending]);
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,status) VALUES
      ($1,$2,$3,'Math','Study functions','active'),($4,$2,$3,'History','Study sources','draft')`,[offering,tutorProfile,subject,draft]);
    await db.query("INSERT INTO public.class_listing_prices VALUES($1,NULL,'VND',40000),($2,NULL,'VND',40000),(NULL,$3,'VND',40000),(NULL,$4,'VND',40000)",
      [post,pending,offering,draft]);
    await db.exec(productionBody('20261129120000_class_post_revision_reports.sql','report_class_post_revision'));
    await db.exec(productionBody('20261129121000_offering_revision_reports.sql','report_offering_revision'));
    await db.exec(`REVOKE ALL ON FUNCTION tnm_private.report_class_post_revision(uuid,uuid,uuid,text,uuid),
      tnm_private.report_offering_revision(uuid,uuid,uuid,uuid,text,uuid) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION tnm_private.report_class_post_revision(uuid,uuid,uuid,text,uuid),
      tnm_private.report_offering_revision(uuid,uuid,uuid,uuid,text,uuid) TO tnm_backend;`);

    const invoke = (actor: string, sql: string, args: unknown[]) => db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)",[actor]);
      return (await tx.query<{data:object}>(sql,[actor,actorSessions.get(actor),...args])).rows[0].data;
    });
    const postReport = (actor: string,id: string,revision: string,operation=randomUUID()) =>
      invoke(actor,'SELECT tnm_private.report_class_post_revision($1,$2,$3,$4,$5) data',[id,revision,operation]);
    const offeringReport = (actor: string,id: string,revision: string,operation=randomUUID()) =>
      invoke(actor,'SELECT tnm_private.report_offering_revision($1,$2,$3,$4,$5,$6) data',[tutorProfile,id,revision,operation]);

    const postOperation=randomUUID(), offeringOperation=randomUUID();
    await expect(postReport(firstActor,post,'1',postOperation)).resolves.toMatchObject({state:'queued'});
    await expect(offeringReport(firstActor,offering,'1',offeringOperation)).resolves.toMatchObject({state:'queued'});
    await db.exec(migration('20261129123000_hide_unlisted_report_targets.sql'));

    for (const [report,owner,publicId,unlisted,operation,notFound] of [
      [postReport,learner,post,pending,postOperation,'Class Post not found'],
      [offeringReport,tutor,offering,draft,offeringOperation,'Offering not found'],
    ] as const) {
      await expect(report(owner,publicId,'1')).rejects.toMatchObject({code:'RP002'});
      await expect(report(owner,unlisted,'9')).rejects.toMatchObject({code:'RP002'});
      for (const id of [missing,unlisted]) {
        for (const revision of ['1','9']) {
          await expect(report(firstActor,id,revision)).rejects.toMatchObject({code:'RP004',message:notFound});
          await expect(report(firstActor,id,revision,operation)).rejects.toMatchObject({code:'RP004',message:notFound});
        }
      }
      await expect(report(firstActor,publicId,'9')).rejects.toMatchObject({code:'RP009'});
      await expect(report(firstActor,publicId,'9',operation)).rejects.toMatchObject({code:'RP009'});
      await expect(report(secondActor,publicId,'1')).resolves.toMatchObject({state:'hidden'});
      await expect(report(firstActor,publicId,'1',operation)).resolves.toMatchObject({state:'queued'});
      await expect(report(firstActor,publicId,'1')).rejects.toMatchObject({code:'RP004',message:notFound});
      await expect(report(firstActor,publicId,'9',operation)).rejects.toMatchObject({code:'RP004',message:notFound});
    }
    await db.query('UPDATE public.class_posts SET public_content_revision=2 WHERE id=$1',[post]);
    await db.query('UPDATE public.tutor_offerings SET public_content_revision=2 WHERE id=$1',[offering]);
    await expect(postReport(firstActor,post,'1',postOperation)).resolves.toMatchObject({revision:'1',state:'queued'});
    await expect(offeringReport(firstActor,offering,'1',offeringOperation)).resolves.toMatchObject({revision:'1',state:'queued'});
    expect((await db.query("SELECT count(*)::int AS n FROM public.audit_logs WHERE action LIKE '%.revision_reported'")).rows)
      .toEqual([{n:4}]);
  } finally {
    await db.close();
  }
},20_000);
