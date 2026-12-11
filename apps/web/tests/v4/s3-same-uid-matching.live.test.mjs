import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { hash, signIn } from './s2-live/marketplace-fixture.mjs';
import { db, launchedOfferings, learner, live, post, tutor } from './s2-learner-direct-fixture.mjs';

test('AV-16 valid sibling roles cannot self-match through direct offering or class post', {timeout:120000}, async () => {
  const siblingId=randomUUID();
  await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
    SELECT $2,auth_user_id,'tutor',$3,full_name,display_name FROM public.users WHERE id=$1`, [learner.id,siblingId,`same_${siblingId.replaceAll('-','').slice(0,20)}`]);
  await db.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
    SELECT $2,'identity_card',$3,$4,$5,1,legal_name,date_of_birth,'image/png',1,$6,'verified','provider',now() FROM public.users WHERE id=$1`,
    [learner.id,siblingId,`synthetic/match/${siblingId}`,Buffer.from('fixture'),randomBytes(32),hash(siblingId)]);
  const {rows:[profile]}=await db.query("INSERT INTO public.tutor_profiles(user_id,moderation_status) VALUES($1,'approved') RETURNING id",[siblingId]);
  await db.query("INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name) VALUES($1,'other','Gia sư','Trung tâm')",[profile.id]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id) VALUES($1)',[siblingId]);
  await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",[siblingId,hash(learner.email)]);
  await db.query(`INSERT INTO tnm_private.role_policy_acceptances(account_id,auth_user_id,role,kind,document_id,content_hash,session_id,login_method,grant_id,credential_revision,grant_revision,operation_id)
    SELECT u.id,u.auth_user_id,d.role,d.kind,d.id,d.content_hash,gen_random_uuid(),g.method,g.id,s.credential_revision,g.revision,gen_random_uuid()
    FROM public.users u JOIN tnm_private.role_policy_documents d ON d.role=u.role AND d.version='s2-e03-fixture'
    JOIN tnm_private.account_login_grants g ON g.account_id=u.id JOIN tnm_private.account_auth_state s ON s.account_id=u.id WHERE u.id=$1`,[siblingId]);
  const context=await tutor.context.browser().newContext({baseURL:live.origin,viewport:{width:1440,height:900},serviceWorkers:'block'});
  try {
    await context.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
    const page=await context.newPage();
    const headers=await signIn(page,{...learner,id:siblingId},'tutor','/tutor/requests');
    const sibling={id:siblingId,page,headers};
    const offer=randomUUID(),slot=randomUUID(), source=launchedOfferings[0];
    await db.query('BEGIN');
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      SELECT $1,$2,discipline_id,'Lớp học tài khoản cùng UID',description,session_minutes,'active' FROM public.tutor_offerings WHERE id=$3`,[offer,profile.id,source.id]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,180000)',[offer]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) SELECT $1,education_level_id FROM public.tutor_offering_education_levels WHERE offering_id=$2',[offer,source.id]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')",[offer]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
      SELECT $1,$2,weekday,starts_local,timezone,1 FROM tnm_private.offering_schedule_proposals WHERE id=$3`,[slot,offer,source.slot]);
    await db.query('COMMIT');
    const csrf=await learner.page.request.get('/api/auth/csrf/session',{headers:learner.headers});
    const response=await learner.page.request.post('/api/requests',{headers:{...learner.headers,Origin:live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken},data:{operationId:randomUUID(),offeringId:offer,scheduleSlotIds:[slot],format:'online',goal:'Kiểm tra hai vai trò cùng định danh đăng nhập.'}});
    expect(response.status()).toBe(409);
    expect(await response.json()).toMatchObject({code:'SAME_AUTH_UID'});
    expect((await db.query('SELECT id FROM public.tutoring_requests WHERE learner_id=$1 AND tutor_id=$2',[learner.id,profile.id])).rows).toEqual([]);
    expect((await db.query('SELECT tnm_private.new_class_identity_failure($1,$2) AS reason',[learner.id,siblingId])).rows).toEqual([{reason:'TE002'}]);
    const sourceRow=(await db.query('SELECT discipline_id FROM public.tutor_offerings WHERE id=$1',[source.id])).rows[0];
    const level=(await db.query('SELECT education_level_id FROM public.tutor_offering_education_levels WHERE offering_id=$1',[source.id])).rows[0];
    const made=await post(learner,'/api/classes',{operationId:randomUUID(),title:'Lớp kiểm tra cùng định danh',disciplineId:sourceRow.discipline_id,educationLevelIds:[level.education_level_id],format:'online',feePerSessionMinor:'180000',sessionMinutes:45,schedule:{timezone:'Asia/Ho_Chi_Minh',slots:[{weekday:1,startsAt:'18:00'}]},learningGoal:'Luyện tập bài tập toán trong bốn tuần.'},201);
    await post(sibling,`/api/classes/${made.id}/applications`,{operationId:randomUUID(),offeringId:offer,coverNote:'Đề xuất dạy toán phù hợp lịch học.'},409);
    expect((await db.query('SELECT id FROM public.class_applications WHERE class_post_id=$1',[made.id])).rows).toEqual([]);
  } finally {await context.close();}
});
