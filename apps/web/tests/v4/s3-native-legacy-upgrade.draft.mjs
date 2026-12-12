import { randomUUID, createHash } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';

test('LES-27 full PostgreSQL migration preserves historical lessons and graded homework', { timeout: 150_000 }, async () => {
  const ids = Object.fromEntries(['learner','tutor','profile','discipline','offering','request','scheduled','completed','slot1','slot2','assignment','submission','object','operation'].map(key => [key, randomUUID()]));
  const version = randomUUID(), key = `legacy/${ids.submission}/work.txt`, bytes = Buffer.from('Bài kiểm tra cũ', 'utf8');
  let oldLessons, oldGrade, oldSubmission, seededLessons = false, seededHomework = false;
  const profile = await startPortableAuthProfile({ beforeMigration: async (name, db) => {
    if (name === '20261007181000_database_v3_scheduling.sql') {
    seededLessons = true;
    const learnerAuth = randomUUID(), tutorAuth = randomUUID();
    await db.query("INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) VALUES($1,'authenticated','authenticated',$2,now(),now(),now()),($3,'authenticated','authenticated',$4,now(),now(),now())", [learnerAuth,`legacy-${learnerAuth}@example.test`,tutorAuth,`legacy-${tutorAuth}@example.test`]);
    await db.query("INSERT INTO public.users(id,auth_user_id,username,full_name,display_name,role) VALUES($1,$2,$3,'Học viên cũ','Học viên cũ','learner'),($4,$5,$6,'Gia sư cũ','Gia sư cũ','tutor')", [ids.learner,learnerAuth,`old_l_${ids.learner.slice(0,8)}`,ids.tutor,tutorAuth,`old_t_${ids.tutor.slice(0,8)}`]);
    await db.query("INSERT INTO public.tutor_profiles(id,user_id,moderation_status) VALUES($1,$2,'approved')", [ids.profile,ids.tutor]);
    await db.query("INSERT INTO public.disciplines(id,name,slug,level_scheme) VALUES($1,'Môn cũ',$2,'academic')", [ids.discipline,`legacy-${ids.discipline}`]);
    await db.query("INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes,fee_minor,status) VALUES($1,$2,$3,'Gói học cũ',45,180000,'draft')", [ids.offering,ids.profile,ids.discipline]);
    await db.query("INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,offering_id,discipline_id,source_type,fee_per_session_minor,currency,status) VALUES($1,$2,$3,$4,$5,'direct',180000,'VND','accepted')", [ids.request,ids.learner,ids.profile,ids.offering,ids.discipline]);
    const { rows: [subject] } = await db.query('SELECT id FROM public.subjects ORDER BY id LIMIT 1');
    expect(subject).toBeTruthy();
    await db.query(`INSERT INTO public.lessons(id,request_id,tutor_id,learner_id,subject_id,starts_at,ends_at,format,fee_per_session_minor,currency,status,completed_at)
      VALUES($1,$3,$4,$5,$6,'2030-01-07 10:00Z','2030-01-07 10:45Z','online',180000,'VND','scheduled',NULL),
            ($2,$3,$4,$5,$6,'2025-01-07 10:00Z','2025-01-07 10:45Z','online',180000,'VND','completed','2025-01-07 10:45Z')`, [ids.scheduled,ids.completed,ids.request,ids.profile,ids.learner,subject.id]);
    oldLessons = (await db.query('SELECT id,request_id,tutor_id,learner_id,starts_at,ends_at,status,fee_per_session_minor::text AS fee,currency FROM public.lessons WHERE id=ANY($1::uuid[]) ORDER BY id', [[ids.scheduled,ids.completed]])).rows;
    }
    if (name === '20261011062123_creator_decides_immutable_class_tuition_v2.sql') {
      await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,180000)', [ids.offering]);
    }
    if (name !== '20261201100000_homework_submission_lifecycle.sql') return;
    seededHomework = true;
    await db.query(`INSERT INTO public.lesson_materials(id,lesson_id,uploaded_by,kind,storage_key,original_name,mime_type,size_bytes,sha256,created_at)
      VALUES($1,$2,$3,'homework',$4,'assignment.txt','text/plain',4,$5,'2025-01-01 10:00Z')`, [ids.assignment,ids.completed,ids.tutor,`legacy/${ids.assignment}/assignment.txt`,'b'.repeat(64)]);
    const sha = createHash('sha256').update(bytes).digest('hex');
    await db.query(`INSERT INTO public.homework_submissions(id,assignment_id,lesson_id,learner_id,storage_key,original_name,mime_type,size_bytes,sha256,submitted_at,ready_at)
      VALUES($1,$2,$3,$4,$5,'work.txt','text/plain',$6,$7,'2025-01-07 11:01Z','2025-01-07 11:02Z')`, [ids.submission,ids.assignment,ids.completed,ids.learner,key,bytes.length,sha]);
    await db.query("INSERT INTO storage.objects(id,bucket_id,name,version,metadata) VALUES($1,'lesson-materials-private',$2,$3,$4)", [ids.object,key,version,JSON.stringify({size:bytes.length})]);
    await db.query("INSERT INTO tnm_private.homework_submission_grades(submission_id,revision,tutor_id,operation_id,score,feedback,graded_at) VALUES($1,1,$2,$3,0,'Điểm gốc','2025-01-07 12:00Z')", [ids.submission,ids.tutor,ids.operation]);
    oldSubmission = (await db.query('SELECT id,assignment_id,lesson_id,learner_id,storage_key,original_name,size_bytes,sha256,submitted_at,ready_at FROM public.homework_submissions WHERE id=$1', [ids.submission])).rows;
    oldGrade = (await db.query('SELECT submission_id,revision,tutor_id,operation_id,score::text,feedback,graded_at FROM tnm_private.homework_submission_grades WHERE submission_id=$1', [ids.submission])).rows;
  } });
  try {
    expect(seededLessons).toBe(true); expect(seededHomework).toBe(true);
    const db = profile.operator;
    expect((await db.query('SELECT id,request_id,tutor_id,learner_id,starts_at,ends_at,status,fee_per_session_minor::text AS fee,currency FROM public.lessons WHERE id=ANY($1::uuid[]) ORDER BY id', [[ids.scheduled,ids.completed]])).rows).toEqual(oldLessons);
    expect((await db.query('SELECT id,assignment_id,lesson_id,learner_id,storage_key,original_name,size_bytes,sha256,submitted_at,ready_at FROM public.homework_submissions WHERE id=$1', [ids.submission])).rows).toEqual(oldSubmission);
    expect((await db.query('SELECT submission_id,revision,tutor_id,operation_id,score::text,feedback,graded_at FROM tnm_private.homework_submission_grades WHERE submission_id=$1', [ids.submission])).rows).toEqual(oldGrade);
    expect((await db.query('SELECT content_revision,attempt_kind,attempt_number,tutor_download_requested_at,tutor_download_revision FROM public.homework_submissions WHERE id=$1', [ids.submission])).rows).toEqual([{content_revision:1,attempt_kind:'initial',attempt_number:1,tutor_download_requested_at:null,tutor_download_revision:null}]);
    expect((await db.query('SELECT submission_id,revision,storage_object_id,storage_version FROM tnm_private.homework_submission_versions WHERE submission_id=$1', [ids.submission])).rows).toEqual([{submission_id:ids.submission,revision:1,storage_object_id:ids.object,storage_version:version}]);
    expect((await db.query('SELECT score::text,content_revision FROM tnm_private.homework_submission_grades WHERE submission_id=$1', [ids.submission])).rows).toEqual([{score:'0.00',content_revision:1}]);
  } finally { await profile.stop(); }
});
