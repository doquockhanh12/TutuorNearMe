import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');

it('publishes clean revisions, preserves exception SLA and catches shared deterministic moderation signals', async () => {
  const db = new PGlite();
  const learner = randomUUID(), admin = randomUUID(), foreign = randomUUID(), subject = randomUUID();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text, status text DEFAULT 'active',
        identity_verification_status text DEFAULT 'verified');
      CREATE TABLE public.class_posts(
        id uuid PRIMARY KEY, learner_id uuid, title text, learning_goal text, discipline_id uuid, format text DEFAULT 'online',
        status text DEFAULT 'open', moderation_status text DEFAULT 'pending', selected_application_id uuid,
        moderated_at timestamptz, moderated_by uuid, moderation_note text, expires_at timestamptz,
        created_at timestamptz DEFAULT clock_timestamp(),updated_at timestamptz DEFAULT clock_timestamp()
      );
      CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid,
        metadata jsonb, before_data jsonb, after_data jsonb, created_at timestamptz DEFAULT clock_timestamp());
      CREATE TABLE public.core_api_mutation_receipts(operation_kind text CHECK(operation_kind='existing'));
      CREATE TABLE public.class_applications(class_post_id uuid);
      CREATE TABLE public.tutoring_requests(class_post_id uuid);
      CREATE TABLE public.commercial_offers(class_post_id uuid);
      CREATE TABLE public.escrows(class_post_id uuid);
      CREATE FUNCTION tnm_private.admin_actor_ready() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT EXISTS (SELECT 1 FROM public.users
          WHERE id::text=current_setting('tnm.actor_user_id',true) AND role='admin') $$;
      CREATE FUNCTION public.touch_fixture_listing() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.updated_at:=now(); RETURN NEW; END $$;
      CREATE TRIGGER update_listing BEFORE UPDATE ON public.class_posts FOR EACH ROW EXECUTE FUNCTION public.touch_fixture_listing();
      INSERT INTO public.users(id,role) VALUES ('${learner}','learner'),('${foreign}','learner'),('${admin}','admin');
    `);
    await db.exec(migration('20261128031934_class_post_moderation_queue.sql'));
    await db.exec(migration('20261128032617_class_post_owner_revision_requeue.sql'));
    await db.exec(migration('20261129116000_class_post_automatic_moderation.sql'));
    const risk = async (value: string) => (await db.query<{ flags:string[] }>(
      'SELECT tnm_private.listing_public_text_risks($1,NULL) AS flags', [value],
    )).rows[0].flags;
    await expect(risk('Luyện phân tích nguồn lịch sử')).resolves.toEqual([]);
    await expect(risk('Gửi vào tｅst@example.test, 090 123 4567 và https://example.test')).resolves.toEqual(['PUBLIC_CONTACT']);
    await expect(risk('+84 (90) 123-4567')).resolves.toEqual(['PUBLIC_CONTACT']);
    await expect(risk('Ghi chú học kỳ 2026101234567, nhắc tới Zalo như một chủ đề.')).resolves.toEqual([]);
    await expect(risk('Nhắn qua Telegram hoặc thanh toán ngoài hệ thống')).resolves.toEqual(['EXTERNAL_TRANSACTION']);
    await expect(risk('Cam kết đạt 100% điểm thi')).resolves.toEqual(['MISLEADING_GUARANTEE']);
    await expect(risk('Cam kết 100% giờ dạy')).resolves.toEqual([]);
    await expect(risk('thi hộ, bằng giả hoặc chứng chỉ giả')).resolves.toEqual(['HARMFUL_OR_FRAUD_SIGNAL']);

    type State = { moderation_status:string; overdue?:boolean; revision?:string; risk_codes?:string[] };
    const as = (actor: string, sql: string, args: unknown[]) => db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE tnm_backend');
      await tx.query("SELECT set_config('tnm.actor_user_id',$1,true)", [actor]);
      return (await tx.query<{ result:State }>(sql,args)).rows[0].result;
    });
    const insert = async (title: string, text: string, actor=learner) => {
      const id = randomUUID();
      await db.query(`INSERT INTO public.class_posts(id,learner_id,title,learning_goal,discipline_id)
        VALUES($1,$2,$3,$4,$5)`, [id,actor,title,text,subject]);
      return id;
    };
    const submit = (id: string, actor=learner) => as(actor, 'SELECT tnm_private.screen_class_post_publication($1,$2,true) result',[actor,id]);
    const detail = (id: string) => as(admin,'SELECT tnm_private.admin_class_post_moderation($1,$2,1,0) result',[admin,id]);
    const edit = (id: string,title: string,text: string) => as(learner,
      'SELECT tnm_private.edit_owned_class_post_text($1,$2,$3,$4) result',[learner,id,title,text]);

    const clean = await insert('Ｌịch sử!', 'Đọc tài liệu');
    await expect(submit(clean,foreign)).rejects.toMatchObject({code:'23514'});
    expect((await submit(clean)).moderation_status).toBe('approved');
    const duplicate = await insert('lịch sử', 'đỌc  tài, liệu');
    expect((await submit(duplicate)).moderation_status).toBe('pending');
    expect((await detail(duplicate)).risk_codes).toEqual(['DUPLICATE_ACTIVE_LISTING']);
    const flagged = await insert('Toán', 'Liên hệ qua Zalo');
    expect((await submit(flagged)).moderation_status).toBe('pending');
    await submit(flagged);
    expect((await detail(flagged)).risk_codes).toEqual(['EXTERNAL_TRANSACTION']);
    await db.query("UPDATE tnm_private.class_post_moderation_queue SET queued_at=clock_timestamp()-interval '25 hours' WHERE class_post_id=$1",[flagged]);
    const old = await detail(flagged);
    expect(old).toMatchObject({overdue:true,moderation_status:'pending'});
    expect((await edit(flagged,'Toán hợp lệ','Củng cố phép cộng')).moderation_status).toBe('approved');

    const fourth = await insert('Khoa học', 'Ôn tập sau giờ học');
    expect((await submit(fourth)).moderation_status).toBe('pending');
    expect((await detail(fourth)).risk_codes).toEqual(['EXCESS_SUBMISSIONS']);
    expect((await edit(fourth,'Khoa học và đời sống','Đọc lại nội dung')).moderation_status).toBe('pending');
    const attemptCount = (await db.query('SELECT count(*)::int AS n FROM tnm_private.listing_publication_screenings WHERE counted_submission')).rows;
    expect(attemptCount).toEqual([{n:4}]);
    await db.query('INSERT INTO public.class_applications VALUES($1)',[clean]);
    await expect(edit(clean,'Không được sửa','Giữ quan hệ đã có')).resolves.toMatchObject({error:'conflict'});
    expect((await db.query(`SELECT count(*)::int AS n FROM public.audit_logs
      WHERE entity_id=$1 AND action='class_post.publication_screened'`,[flagged])).rows).toEqual([{n:2}]);
  } finally { await db.close(); }
}, 45_000);
