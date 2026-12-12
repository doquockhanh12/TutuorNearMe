import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';
const require = createRequire(new URL('../../../api/package.json', import.meta.url));
const { PGlite } = require('@electric-sql/pglite');
const id = n => `e0500000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const tutor=id(1), learner=id(2), profile=id(3), first=id(4), second=id(5), req=id(6);
const lessonRows = [
  {id:first, starts_at:'2026-12-09T23:00:00Z',ends_at:'2026-12-09T23:45:00Z'},
  {id:second,starts_at:'2026-12-09T23:45:00Z',ends_at:'2026-12-10T00:30:00Z'},
  {id:id(7),starts_at:'2026-12-10T23:00:00Z',ends_at:'2026-12-10T23:45:00Z'},
].map(row => ({...row,request_id:req,tutor_id:profile,learner_id:learner,status:'scheduled',format:'online',learning_title_snapshot:'Đại số liên tiếp', disciplines:{name:'Đại số liên tiếp'}}));

test('E05-03 actual SQL groups adjacent lessons and permits check-in only at first boundary', {timeout:45000}, async () => {
  const db = new PGlite();
  try {
    const fixture = readFileSync(new URL('../../../api/src/lessons/attendance-capture.migration.spec.ts',import.meta.url),'utf8');
    const dependencies = fixture.match(/const dependencies = `([\s\S]*?)`;/)?.[1];
    assert.ok(dependencies);
    await db.exec(dependencies);
    for (const file of ['20261107121539_attendance_capture_geofence_watermarks','20261107123805_attendance_required_lesson_location',
      '20261127161826_online_attendance_camera_evidence','20261127162145_online_lesson_meeting_url',
      '20261127164311_attendance_group_boundaries','20261128003215_prior_checkout_obligation','20261128103000_attendance_intent_group_revision']) {
      await db.exec(readFileSync(new URL(`../../../../supabase/migrations/${file}.sql`,import.meta.url),'utf8'));
    }
    await db.query("INSERT INTO public.users(id,role) VALUES($1,'tutor'),($2,'learner')",[tutor,learner]);
    await db.query('INSERT INTO public.tutor_profiles VALUES($1,$2)',[profile,tutor]);
    await db.query("INSERT INTO public.tutoring_requests VALUES($1,'accepted')",[req]);
    await db.query(`INSERT INTO public.lessons(id,request_id,tutor_id,learner_id,format,starts_at,ends_at,confirmed_schedule_slot_id) VALUES
      ($1,$3,$4,$5,'online',statement_timestamp()-interval '1 minute',statement_timestamp()+interval '10 minutes',$1),
      ($2,$3,$4,$5,'online',statement_timestamp()+interval '10 minutes',statement_timestamp()+interval '20 minutes',$2)`,[first,second,req,profile,learner]);
    await db.query(`INSERT INTO public.confirmed_schedule_slots SELECT id,request_id,learner_id,tutor_id,starts_at,ends_at,'confirmed' FROM public.lessons`);
    await db.query('INSERT INTO tnm_private.lesson_completion_windows VALUES($1,ARRAY[$1,$2]::uuid[],1),($2,ARRAY[$1,$2]::uuid[],1)',[first,second]);
    await db.exec('SET ROLE tnm_backend');
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)",[tutor]);
    const group = async lesson => (await db.query('SELECT lesson_ids,revision FROM tnm_private.lesson_attendance_group($1,$2)',[tutor,lesson])).rows[0];
    const display=await group(first);
    assert.deepEqual(display.lesson_ids,[first,second]);
    assert.deepEqual(await group(second),display);
    const capture = lesson => db.query('SELECT tnm_private.attendance_capture_command($1,$2,$3,$4,$5,$6,$7) AS data',
      [tutor,lesson,'intent',null,null,randomUUID(),JSON.stringify({eventType:'check_in',groupRevision:display.revision})]);
    await assert.rejects(capture(second),error=>error.code==='AT013');
    assert.equal((await capture(first)).rows[0].data.lessonId,first);
  } finally {await db.close();}
});

test('E05-03 both desktop timetables render adjacent and next-day lessons from the same API rows', {timeout:30000}, async () => {
  const browser=await browserFixture();
  try {
    for (const [role,path] of [['learner','/learner/schedule'],['tutor','/tutor/timetable']]) {
      const {context,page,pageErrors}=await scenario(browser,{role});
      const cdp=await context.newCDPSession(page);
      await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Ho_Chi_Minh'});
      await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+07:00'));
      if (role==='tutor') await context.route('**/api/tutors/me/profile',route=>route.fulfill({json:{id:profile,moderation_status:'approved',tutor_subjects:[],tutor_levels:[],tutor_formats:[]}}));
      await context.route('**/api/lessons?*',route=>route.fulfill({json:{data:lessonRows,meta:{page:1,limit:20,hasMore:false}}}));
      await page.goto(path);
      const timeline=page.locator('.weekly-timeline');
      await expect(timeline.getByText('06:00',{exact:true}).first()).toBeVisible();
      await expect(timeline.getByRole('button',{name:/Đại số liên tiếp/})).toHaveCount(3);
      for (const [date,time] of [['2026-12-10','06:00'],['2026-12-10','06:45'],['2026-12-11','06:00']]) {
        await expect(timeline.getByRole('button',{name:new RegExp(`Đại số liên tiếp.*${date} ${time}`)})).toHaveCount(1);
      }
      assert.deepEqual(pageErrors,[]);
      await context.close();
    }
  } finally {await browser.close();}
});



for (const [role,path] of [['learner','/learner/schedule'],['tutor','/tutor/timetable']]) {
  test(`E05-03 ${role} desktop shows the 05:00 lead-in without splitting 06:00 lessons`, {timeout:20000}, async () => {
    const browser=await browserFixture();
    try {
      const {context,page}=await scenario(browser,{role});
      const cdp=await context.newCDPSession(page);
      await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Ho_Chi_Minh'});
      await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+07:00'));
      if (role==='tutor') await context.route('**/api/tutors/me/profile',route=>route.fulfill({json:{id:profile,moderation_status:'approved',tutor_subjects:[],tutor_levels:[],tutor_formats:[]}}));
      await context.route('**/api/lessons?*',route=>route.fulfill({json:{data:lessonRows,meta:{page:1,limit:20,hasMore:false}}}));
      await page.goto(path);
      const board=page.locator('.weekly-timeline');
      await expect(board.locator('.weekly-timeline-axis-band.is-lead-in')).toHaveCount(1);
      await expect(board.locator('.weekly-timeline-axis-band.is-lead-in .weekly-timeline-axis-main span').first()).toHaveText('05:00');
      await expect(board.locator('.weekly-timeline-hour.is-lead-in')).toHaveCount(7);
    } finally {await browser.close();}
  });
}
