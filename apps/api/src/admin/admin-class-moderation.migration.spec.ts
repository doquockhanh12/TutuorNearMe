import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(new URL(
  '../../../../supabase/migrations/20261128031934_class_post_moderation_queue.sql', import.meta.url,
), 'utf8');
const ownerRevision = readFileSync(new URL(
  '../../../../supabase/migrations/20261128032617_class_post_owner_revision_requeue.sql', import.meta.url,
), 'utf8');
const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const reason = 'Reviewed the flagged listing content';

it('orders the private queue by 24-hour SLA and publishes only a current explicit approval', async () => {
  const db = new PGlite();
  const [admin, owner, unverifiedOwner, overdue, recent, unverified, matched, expired] = [1, 2, 3, 4, 5, 6, 7, 8].map(id);
  type Review = {
    id: string; title: string; revision: string; overdue: boolean; queued_at: string | null;
    moderated_by: string | null; moderated_at: string | null; moderation_status: string;
  };
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend, authenticated;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text, identity_verification_status text);
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $actor$
          SELECT EXISTS(SELECT 1 FROM public.users
            WHERE id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND role='admin' AND status='active')
        $actor$;
      CREATE TABLE public.class_posts(
        id uuid PRIMARY KEY, learner_id uuid NOT NULL, title varchar NOT NULL DEFAULT 'Title',
        learning_goal text NOT NULL DEFAULT 'Learning goal', format varchar NOT NULL DEFAULT 'online',
        discipline_id uuid NOT NULL DEFAULT gen_random_uuid(), status varchar NOT NULL DEFAULT 'open',
        moderation_status varchar NOT NULL DEFAULT 'pending', selected_application_id uuid,
        moderated_by uuid, moderated_at timestamptz, moderation_note text, expires_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE TABLE public.audit_logs(
        actor_user_id uuid, action varchar, entity_type varchar, entity_id uuid,
        before_data jsonb, after_data jsonb, metadata jsonb, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE public.class_applications(class_post_id uuid);
      CREATE TABLE public.tutoring_requests(class_post_id uuid);
      CREATE TABLE public.commercial_offers(class_post_id uuid);
      CREATE TABLE public.escrows(class_post_id uuid);
      CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $updated$
      BEGIN NEW.updated_at := now(); RETURN NEW; END $updated$;
      CREATE TRIGGER class_posts_set_updated_at_trg BEFORE UPDATE ON public.class_posts
        FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
      CREATE TABLE public.core_api_mutation_receipts(
        operation_kind text CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK (operation_kind='original')
      );
      INSERT INTO public.users VALUES
        ('${admin}', 'admin', 'active', 'verified'), ('${owner}', 'learner', 'active', 'verified'),
        ('${unverifiedOwner}', 'learner', 'active', 'pending');
      INSERT INTO public.class_posts(id, learner_id, created_at) VALUES
        ('${overdue}', '${owner}', clock_timestamp() - interval '25 hours');
    `);
    await db.exec(migration);
    await db.exec(ownerRevision);
    await db.query('INSERT INTO public.class_posts(id, learner_id) VALUES ($1,$2),($3,$4)', [recent, owner, unverified, unverifiedOwner]);
    await db.query('INSERT INTO public.class_posts(id, learner_id, selected_application_id) VALUES ($1,$2,$3)', [matched, owner, id(9)]);
    await db.query("INSERT INTO public.class_posts(id, learner_id, expires_at) VALUES ($1,$2,clock_timestamp() - interval '1 hour')", [expired, owner]);

    const asActor = <T>(actor: string, sql: string, params: unknown[]) => db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id', $1, true)", [actor]);
      return (await tx.query<{ result: T }>(sql, params)).rows.map(row => row.result);
    });
    const read = (post: string | null = null) => asActor<Review>(admin,
      'SELECT result FROM tnm_private.admin_class_post_moderation($1,$2,51,0) AS review(result)', [admin, post]);
    const decide = (post: string, revision: string, action: string) => asActor<Review | { error: string }>(admin,
      'SELECT tnm_private.admin_decide_class_post_moderation($1,$2,$3,$4,$5) AS result',
      [admin, post, action, revision, reason]);

    expect(await read()).toEqual([
      expect.objectContaining({ id: overdue, overdue: true, moderation_status: 'pending' }),
      expect.objectContaining({ id: recent, overdue: false, moderation_status: 'pending' }),
      expect.objectContaining({ id: unverified, overdue: false, moderation_status: 'pending' }),
    ]);
    const [original] = await read(overdue);
    await db.query("UPDATE public.class_posts SET title='Corrected', updated_at=clock_timestamp() WHERE id=$1", [overdue]);
    const [edited] = await read(overdue);
    expect(edited).toMatchObject({ title: 'Corrected', queued_at: original.queued_at });
    expect(await decide(overdue, original.revision, 'approve')).toEqual([{ error: 'conflict' }]);
    for (const blocked of [unverified, matched, expired]) {
      const [review] = await read(blocked);
      expect(await decide(blocked, review.revision, 'approve')).toEqual([{ error: 'conflict' }]);
    }
    const [approved] = await decide(overdue, edited.revision, 'approve');
    expect(approved).toMatchObject({ id: overdue, moderation_status: 'approved', moderated_by: admin, queued_at: null });
    expect(await decide(overdue, edited.revision, 'approve')).toEqual([{ error: 'conflict' }]);
    expect((await read()).map(post => post.id)).toEqual([recent, unverified]);

    const [approvedReview] = await read(overdue);
    expect(await decide(overdue, approvedReview.revision, 'flag')).toEqual([
      expect.objectContaining({ id: overdue, moderation_status: 'pending', overdue: false, queued_at: expect.any(String) }),
    ]);
    const [flagged] = await read(overdue);
    expect(await decide(overdue, flagged.revision, 'reject')).toEqual([
      expect.objectContaining({ id: overdue, moderation_status: 'rejected', queued_at: null }),
    ]);
    expect((await db.query('SELECT actor_user_id,entity_id,before_data,metadata,created_at FROM public.audit_logs ORDER BY created_at')).rows)
      .toEqual(['approve', 'flag', 'reject'].map(action => expect.objectContaining({
        actor_user_id: admin, entity_id: overdue, before_data: expect.objectContaining({ revision: expect.any(String) }),
        metadata: { action, reason }, created_at: expect.anything(),
      })));
    await expect(asActor(owner, 'SELECT tnm_private.admin_decide_class_post_moderation($1,$2,$3,$4,$5) AS result',
      [admin, recent, 'approve', (await read(recent))[0].revision, reason])).rejects.toMatchObject({ code: '42501' });
    await expect(db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE authenticated');
      await tx.query('SELECT tnm_private.admin_class_post_moderation($1,NULL,51,0)', [admin]);
    })).rejects.toMatchObject({ code: '42501' });
    await db.exec("INSERT INTO public.core_api_mutation_receipts VALUES ('original'),('admin.class_post.moderation')");
    await expect(db.exec("INSERT INTO public.core_api_mutation_receipts VALUES ('unregistered')"))
      .rejects.toMatchObject({ code: '23514' });

    const edit = (actor: string, post: string, title: string, goal: string | null = null) =>
      asActor<Review | { error: string }>(actor,
        'SELECT tnm_private.edit_owned_class_post_text($1,$2,$3,$4) AS result', [actor, post, title, goal]);
    expect(await edit(owner, overdue, 'Corrected')).toEqual([{ error: 'conflict' }]);
    await expect(edit(admin, overdue, 'Replacement')).rejects.toMatchObject({ code: '42501' });
    expect(await edit(owner, unverified, 'Replacement')).toEqual([{ error: 'not_found' }]);
    expect(await edit(owner, expired, 'Replacement')).toEqual([{ error: 'conflict' }]);
    await db.query('INSERT INTO public.commercial_offers VALUES ($1)', [recent]);
    expect(await edit(owner, recent, 'Related replacement')).toEqual([{ error: 'conflict' }]);

    expect(await edit(owner, overdue, 'New owner text', 'Revised learning goal')).toEqual([
      expect.objectContaining({ id: overdue, title: 'New owner text', moderation_status: 'pending' }),
    ]);
    const [requeued] = await read(overdue);
    expect(requeued).toMatchObject({ overdue: false, queued_at: expect.any(String), moderated_by: admin });
    expect(await decide(overdue, flagged.revision, 'approve')).toEqual([{ error: 'conflict' }]);
    await edit(owner, overdue, 'Second owner correction');
    const [furtherEdited] = await read(overdue);
    expect(furtherEdited.queued_at).toBe(requeued.queued_at);
    expect((await db.query(`
      SELECT actor_user_id, before_data, after_data, metadata FROM public.audit_logs
      WHERE action='class_post.owner_revision' ORDER BY created_at`)).rows).toEqual([
      expect.objectContaining({ actor_user_id: owner,
        before_data: expect.objectContaining({ title: 'Corrected', moderation_status: 'rejected' }),
        after_data: expect.objectContaining({ title: 'New owner text', revision: requeued.revision }),
        metadata: { requeued: true },
      }),
      expect.objectContaining({ actor_user_id: owner,
        before_data: expect.objectContaining({ revision: requeued.revision }),
        after_data: expect.objectContaining({ title: 'Second owner correction', revision: furtherEdited.revision }),
        metadata: { requeued: false },
      }),
    ]);
  } finally {
    await db.close();
  }
}, 30_000);
