import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';

export const hash = data => createHash('sha256').update(data).digest('hex');

export async function seedPolicies(db) {
  await db.query(`INSERT INTO tnm_private.role_policy_documents (role,kind,version,effective_at,content,content_hash,official_source_refs)
    SELECT role,kind,'s2-e03-fixture','2026-11-15','S2 terms fixture',$1,ARRAY['s2-e03-fixture']
    FROM unnest(ARRAY['learner','tutor']) role CROSS JOIN unnest(ARRAY['terms_and_policy','role_commitment']) kind`, [hash('S2 terms fixture')]);
}

export async function seedAccount(db, role, name, phoneSuffix) {
  const uid = randomUUID(), id = randomUUID();
  const email = `s2-${uid}@example.test`;
  const password = `S2-Fixture-${randomBytes(16).toString('hex')}`;
  const repo = fileURLToPath(new URL('../../../../../', import.meta.url));
  const build = resolve(repo, process.env.S1_API_DIST || 'apps/api/dist');
  const { hashAccountPassword } = await import(pathToFileURL(resolve(build, 'auth/account-password.js')).href);
  await db.query(`INSERT INTO auth.users (id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
    VALUES ($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`, [uid, email, `12025550${phoneSuffix}`]);
  await db.query(`INSERT INTO public.users (id,auth_user_id,role,username,full_name,display_name)
    VALUES ($1,$2,$3,$4,$5,$5)`, [id, uid, role, `s2_${id.replaceAll('-', '').slice(0, 20)}`, name]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id) VALUES ($1)', [id]);
  await db.query('INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES ($1,$2)', [uid, await hashAccountPassword(password)]);
  await db.query(`INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint)
    VALUES ($1,'email_password',$2)`, [id, hash(email)]);
  await db.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,
    document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,
    sha256,verification_status,verification_method,verified_at)
    VALUES($1,'identity_card',$2,$3,$4,1,$5,'1990-05-20','image/png',1,$6,'verified','provider',now())`,
  [id, 'synthetic/s2-e03/' + id, Buffer.from('synthetic-fixture'), randomBytes(32), name, hash(id)]);
  await db.query(`INSERT INTO tnm_private.role_policy_acceptances(account_id,auth_user_id,role,kind,document_id,content_hash,
    session_id,login_method,grant_id,credential_revision,grant_revision,operation_id)
    SELECT u.id,u.auth_user_id,d.role,d.kind,d.id,d.content_hash,gen_random_uuid(),g.method,g.id,s.credential_revision,g.revision,gen_random_uuid()
    FROM public.users u JOIN tnm_private.role_policy_documents d ON d.role=u.role AND d.version='s2-e03-fixture'
    JOIN tnm_private.account_login_grants g ON g.account_id=u.id JOIN tnm_private.account_auth_state s ON s.account_id=u.id
    WHERE u.id=$1`, [id]);
  if (role === 'learner') {
    await db.query('INSERT INTO public.learner_profiles(user_id) VALUES ($1)', [id]);
    await db.query(`INSERT INTO tnm_private.learner_student_profiles
      (account_id,full_name,age_category,school_attendance,authorized_to_enroll,voluntary_participation)
      VALUES($1,$2,'adult','not_enrolled',true,true)`, [id, name]);
    return { id, email, password };
  }
  const { rows: [tutor] } = await db.query(`INSERT INTO public.tutor_profiles(user_id,moderation_status)
    VALUES ($1,'approved') RETURNING id`, [id]);
  await db.query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
    VALUES ($1,'other','Synthetic occupation','Synthetic workplace')`, [tutor.id]);
  return { id, tutorId: tutor.id, email, password };
}

export async function signIn(page, account, role, target = '/learner/search') {
  const [guest] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/auth/me'),
    page.goto(target),
  ]);
  expect(guest.status(), 'A fresh browser context must be anonymous').toBe(401);
  await expect(page).toHaveURL(url => url.pathname === '/login');
  await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill(account.email);
  await page.getByLabel('Mật khẩu *', { exact: true }).fill(account.password);
  const [login] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/auth/login'),
    page.getByRole('button', { name: 'Đăng nhập', exact: true }).click(),
  ]);
  expect(login.status(), 'Fixture POST /api/auth/login must succeed').toBe(200);
  await page.getByTestId(`role-card-${role}`).click();
  const [selection] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/auth/account/select'),
    page.getByTestId('role-select-submit').click(),
  ]);
  expect(selection.status(), 'Fixture POST /api/auth/account/select must succeed').toBe(200);
  await expect(page).toHaveURL(url => url.pathname === target);
  const response = await page.request.get('/api/auth/me');
  expect(response.status()).toBe(200);
  const session = await response.json();
  assert.equal(session.context.accountId, account.id);
  return { 'X-Account-Id': session.context.accountId, 'X-Account-Context': session.context.context };
}
