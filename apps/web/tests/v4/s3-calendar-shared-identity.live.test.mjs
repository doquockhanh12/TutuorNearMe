import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { hash, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('TF-CAL-02 a separate Tutor account on the same identity cannot read or edit the Learner class', { timeout: 120_000 }, async () => {
  const requestId = await create(launchedOfferings[0], 'Kiểm tra quyền xem lịch với hai vai trò cùng tài khoản.');
  await approve(requestId);
  await deposit(total);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(requestId);
  const lessonId = lessons[0].id;
  const before = await booking(requestId);

  const siblingId = randomUUID();
  await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
    SELECT $2,u.auth_user_id,'tutor',$3,u.full_name,u.display_name FROM public.users u WHERE u.id=$1`,
  [learner.id, siblingId, `same_${siblingId.replaceAll('-', '').slice(0, 20)}`]);
  await db.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,
      document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,
      sha256,verification_status,verification_method,verified_at)
    SELECT $2,'identity_card',$3,$4,$5,1,u.legal_name,u.date_of_birth,'image/png',1,$6,'verified','provider',now()
    FROM public.users u WHERE u.id=$1`, [learner.id, siblingId, `synthetic/calendar/${siblingId}`, Buffer.from('synthetic-fixture'),
    randomBytes(32), hash(siblingId)]);
  const { rows: [siblingTutor] } = await db.query(`INSERT INTO public.tutor_profiles(user_id,moderation_status)
    VALUES($1,'approved') RETURNING id`, [siblingId]);
  await db.query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
    VALUES($1,'other','Gia sư tổng hợp','Nơi làm việc tổng hợp')`, [siblingTutor.id]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id) VALUES($1)', [siblingId]);
  await db.query(`INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint)
    VALUES($1,'email_password',$2)`, [siblingId, hash(learner.email)]);
  await db.query(`INSERT INTO tnm_private.role_policy_acceptances(account_id,auth_user_id,role,kind,document_id,content_hash,
      session_id,login_method,grant_id,credential_revision,grant_revision,operation_id)
    SELECT u.id,u.auth_user_id,d.role,d.kind,d.id,d.content_hash,gen_random_uuid(),g.method,g.id,s.credential_revision,g.revision,gen_random_uuid()
    FROM public.users u JOIN tnm_private.role_policy_documents d ON d.role=u.role AND d.version='s2-e03-fixture'
    JOIN tnm_private.account_login_grants g ON g.account_id=u.id JOIN tnm_private.account_auth_state s ON s.account_id=u.id
    WHERE u.id=$1`, [siblingId]);

  const context = await tutor.context.browser().newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 } });
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const headers = await signIn(page, { ...learner, id: siblingId }, 'tutor', '/tutor/requests');
    const list = `/api/lessons?requestId=${requestId}`;
    const path = `/api/lessons/${lessonId}`;
    const owner = await learner.page.request.get(list, { headers: learner.headers });
    expect(owner.status()).toBe(200);
    expect((await owner.json()).data.map(row => row.id).sort()).toEqual(lessons.map(row => row.id).sort());
    const scoped = await page.request.get(list, { headers });
    expect(scoped.status()).toBe(200);
    expect((await scoped.json()).data).toEqual([]);
    for (const blocked of [path, `${path}/notes`]) {
      const result = await page.request.get(blocked, { headers });
      expect([403, 404]).toContain(result.status());
      expect(JSON.stringify(await result.json())).not.toContain(lessonId);
    }
    const csrf = await page.request.get('/api/auth/csrf/session', { headers });
    expect(csrf.status()).toBe(200);
    const edit = await page.request.patch(`${path}/meeting-url`, {
      headers: { ...headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
      data: { operationId: randomUUID(), meetingUrl: 'https://classroom.example.test/synthetic' },
    });
    expect([403, 404]).toContain(edit.status());
    expect(await booking(requestId)).toEqual(before);
  } finally { await context.close(); }
});
