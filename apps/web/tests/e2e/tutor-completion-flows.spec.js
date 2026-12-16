import { test, expect } from '@playwright/test';
import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
import { resetDemo, login, logout, fixedTime } from './demoHelpers.js';
import { timeLabel } from '../../src/data/tutorSchedule.js';
import { selectTutorTier } from '../../src/features/domain/commerce.js';

test('TUTOR-FLOW tier and profile catalog read runtime data without invented punctuality',async({page})=>{
  const state=createDemoState(fixedTime);state.subjects[0].isActive=false;
  await resetDemo(page,{state});await login(page,'giabao','/tutor/profile');
  const tier=selectTutorTier(state,'quoc-bao');
  await expect(page.getByLabel('Danh hiệu gia sư')).toContainText(`${tier.feePercent}%`,{timeout:25000});
  if(!Number.isFinite(tier.punctuality))await expect(page.getByLabel('Danh hiệu gia sư')).toContainText('Chưa đủ dữ liệu xác nhận');
  await expect(page.locator('#tutor-active-subjects option')).toHaveCount(state.subjects.filter(s=>s.isActive).length);
  await expect(page.locator('#tutor-active-subjects option[value="Toán"]')).toHaveCount(0);
});

test('TUTOR-FLOW Help opens the appeal workflow with messaging deferred',async({page})=>{
  await resetDemo(page);await login(page,'giabao','/help');
  await expect(page.getByRole('button',{name:'Chat với đội ngũ hỗ trợ'})).toHaveCount(0);
  await page.getByRole('link',{name:'Gửi Đơn Khiếu nại / Kháng cáo'}).click();
  await expect(page).toHaveURL(/\/appeals$/);
  await expect(page.getByRole('heading',{name:'Kháng cáo', exact:true})).toBeVisible();
});

test('TUTOR-FLOW Wallet fee labels follow the same earned tier as bidding',async({page})=>{
  const state=createDemoState(fixedTime);const profile=state.profiles.find(p=>p.id==='quoc-bao');
  profile.rating=4.9;profile.punctualityRate=99;
  const count=state.lessons.filter(l=>l.tutorId===profile.id&&l.status==='completed').length;
  for(let i=count;i<30;i++)state.lessons.push({id:`test-tier-${i}`,tutorId:profile.id,status:'completed',date:'2026-09-01'});
  await resetDemo(page,{state});await login(page,'giabao','/tutor/wallet');
  await expect(page.locator('main')).toContainText('7%');
  await expect(page.locator('main')).toContainText('93%');
});

test('TUTOR-FLOW copies safe sharing information and opens the local demo trip within mobile bounds', async ({ page, context }) => {
  const state = createDemoState(fixedTime);
  const lesson = state.lessons.find(item => item.id === 'seed-0');
  expect(lesson.place).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await resetDemo(page, { state });
  await login(page, 'giabao', '/tutor/classes/seed-0');
  const origin = new URL(page.url()).origin;
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await page.getByRole('button', { name: 'Chia sẻ buổi dạy', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã sao chép thông tin buổi dạy để chia sẻ cho người thân.' })).toBeVisible();
  const date = new Date(lesson.date + 'T12:00:00+07:00').toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
  });
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe('[TutorNearMe] Buổi dạy an toàn ' + lesson.subject + ' - Ngày ' + date + '. Mã buổi: ' + lesson.id);
  expect(copied).not.toContain(lesson.place);
  expect(copied).not.toMatch(/(?:\+84|0)\d{8,10}\b/);

  await page.goto('/safety/trip?lesson=' + encodeURIComponent(lesson.id));
  await expect(page.getByRole('heading', { name: 'Hành trình buổi dạy demo', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: new RegExp(lesson.subject) })).toBeVisible();
  await expect(page.locator('main')).toContainText(/không.*GPS/i);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('TUTOR-FLOW onboarding checklist and two student card images persist', async ({page})=>{
  await resetDemo(page); await login(page,'giabao','/tutor/profile');
  const image={name:'student-card.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5ZkAAAAASUVORK5CYII=','base64')};
  await page.getByLabel('Ảnh mặt trước thẻ sinh viên').setInputFiles(image);
  await page.getByLabel('Ảnh mặt sau thẻ sinh viên').setInputFiles({...image,name:'student-card-back.png'});
  await page.getByRole('button',{name:'Gửi hồ sơ xác minh demo'}).click();
  await expect(page.getByRole('status').filter({ hasText: 'chờ Admin' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('img',{name:'Mặt trước thẻ sinh viên'})).toBeVisible();
  await expect(page.getByRole('img',{name:'Mặt sau thẻ sinh viên'})).toBeVisible();
  await page.goto('/tutor/dashboard');
  await expect(page.getByLabel('Checklist hồ sơ gia sư')).toContainText('6/6');
});

test('TUTOR-FLOW pending application can be withdrawn and remains withdrawn on reload',async({page})=>{
  await resetDemo(page); await login(page,'giabao','/tutor/find-students');
  await page.getByRole('tab',{name:/Đơn ứng tuyển của tôi/}).click();
  const card=page.locator('.my-proposal-card').first();
  await card.getByRole('button',{name:'Rút đơn ứng tuyển'}).click();
  await expect(card).toContainText('Đã rút đơn'); await page.reload();
  await page.getByRole('tab',{name:/Đơn ứng tuyển của tôi/}).click();
  await expect(page.locator('.my-proposal-card').first()).toContainText('Đã rút đơn');
});

test('TUTOR-FLOW lesson progress, material and learner review persist through the shared domain', async ({ page }) => {
  const state = createDemoState(fixedTime);
  const lesson = state.lessons.find(item => item.id === 'seed-0' && item.learnerId === 'demo-learner');
  const lessonEnd = new Date(new Date(lesson.date + 'T00:00:00+07:00').getTime() + (lesson.end + 1) * 60_000);
  const learnerClass = '/learner/classes/' + lesson.classPostId;
  const timetable = '/tutor/timetable';
  const readState = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  const savedLesson = async () => (await readState()).lessons.find(item => item.id === lesson.id);
  const openLesson = async () => {
    const when = lesson.date + ' ' + timeLabel(lesson.start) + '–' + timeLabel(lesson.end);
    await page.locator('.weekly-timeline').getByRole('button', { name: new RegExp(lesson.subject + '.*' + when) }).click();
    const dialog = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
    await expect(dialog).toContainText(lesson.learner);
    return dialog;
  };
  await resetDemo(page, { state, referenceTime: lessonEnd });
  await login(page, 'giabao', timetable);
  let dialog = await openLesson();
  await dialog.getByLabel('Nhận xét tiến độ buổi học').fill('Đã nắm chắc nội dung; luyện thêm bài tập.');
  await dialog.getByLabel('Tài liệu và bài tập buổi học').setInputFiles({
    name: 'lesson.txt', mimeType: 'text/plain', buffer: Buffer.from('Demo lesson material'),
  });
  await dialog.getByRole('button', { name: 'Lưu tiến độ và tài liệu' }).click();
  await expect(dialog.getByRole('link', { name: 'lesson.txt', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Đánh dấu hoàn tất', exact: true }).click();
  await expect(dialog.getByRole('status').filter({ hasText: 'Đã ghi nhận xác nhận của gia sư' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Gửi đánh giá người học' })).toHaveCount(0);
  const tutorConfirmed = await savedLesson();
  expect(tutorConfirmed.tutorConfirmedCompletedAt).toBeTruthy();
  expect(tutorConfirmed.status).not.toBe('completed');
  await dialog.getByRole('button', { name: 'Đóng chi tiết lớp học', exact: true }).click();

  await logout(page);
  await login(page, 'minhanh', learnerClass);
  await page.getByRole('button', { name: 'Buổi ' + lesson.sessionIndex, exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận hoàn thành buổi học', exact: true }).click();
  await expect(page.getByText('Học viên đã xác nhận hoàn thành buổi học này', { exact: false })).toBeVisible();
  await expect.poll(async () => (await savedLesson()).status).toBe('completed');

  await logout(page);
  await login(page, 'giabao', timetable);
  dialog = await openLesson();
  await expect(dialog.getByRole('link', { name: 'lesson.txt', exact: true })).toBeVisible();
  await dialog.getByLabel('Đánh giá người học').selectOption('5');
  await dialog.getByLabel('Nhận xét về người học').fill('Người học tích cực và đúng giờ.');
  await dialog.getByRole('button', { name: 'Gửi đánh giá người học' }).click();
  await expect(dialog).toContainText('Đã lưu đánh giá người học');
  const runtime = await readState();
  const saved = runtime.lessons.find(item => item.id === lesson.id);
  expect(saved.progress).toContain('Đã nắm chắc');
  expect(saved.materials.some(material => material.name === 'lesson.txt')).toBe(true);
  expect(runtime.twoWayReviews.some(review => review.lessonId === lesson.id)).toBe(true);
});

for(const width of [1440,1024,390])test(`TUTOR-QA all connected Tutor screens and dialogs remain usable at ${width}px`,async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.setViewportSize({width,height:900});await resetDemo(page);await login(page,'giabao','/tutor/dashboard');
  for(const path of ['dashboard','profile','timetable','find-students','requests','requests/req-1','income','wallet']){
    await page.goto(`/tutor/${path}`);await page.evaluate(()=>document.fonts.ready);
    await expect(page.getByRole('heading',{level:1})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth),path).toBeLessThanOrEqual(width);
    await page.screenshot({path:`playwright-report/completion-tutor/qa/${width}-${path.replaceAll('/','-')}.png`,fullPage:true});
    if(path==='timetable'){
      const timelines=page.locator('.weekly-timeline-scroll');await expect(timelines).toHaveCount(1);
      for(const timeline of await timelines.all()){
        await timeline.evaluate(el=>{el.scrollTop=el.scrollHeight;el.scrollLeft=el.scrollWidth;});
        expect(await timeline.evaluate(el=>Math.abs(el.scrollHeight-el.clientHeight-el.scrollTop))).toBeLessThanOrEqual(1);
      }
      await page.screenshot({path:`playwright-report/completion-tutor/qa/${width}-timetable-end.png`,fullPage:true});
      await page.goto('/tutor/classes/seed-0');
      const safetyHeading = page.getByRole('heading', { name: 'Khiên An Toàn Gia Sư', exact: true });
      const shareButton = page.getByRole('button', { name: 'Chia sẻ buổi dạy', exact: true });
      await expect(safetyHeading).toBeVisible();
      await expect(shareButton).toBeVisible();
      for (const element of [safetyHeading, shareButton]) {
        const bounds = await element.boundingBox();
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      }
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } },
      }));
      await shareButton.click();
      await expect(page.getByRole('status').filter({ hasText: 'Chưa sao chép được thông tin buổi dạy' })).toBeVisible();
      await expect(page.getByText(/Đã sao chép thông tin buổi dạy/)).toHaveCount(0);
      await page.evaluate(() => { delete navigator.clipboard; });
      await page.context().grantPermissions(['clipboard-write'], { origin: new URL(page.url()).origin });
      await shareButton.click();
      await expect(page.getByRole('status').filter({ hasText: 'Đã sao chép thông tin buổi dạy để chia sẻ cho người thân.' })).toBeVisible();
      await page.screenshot({path:`playwright-report/completion-tutor/qa/${width}-share.png`});
    }
    if(path==='wallet'){
      await page.getByRole('button',{name:'Rút về ngân hàng',exact:true}).click();
      const dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Số tài khoản ngân hàng *:', { exact: true })).toBeVisible();
      const bounds=await dialog.boundingBox();expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
      const heading=await dialog.getByRole('heading',{level:2}).boundingBox();const close=await dialog.getByRole('button',{name:'Đóng cửa sổ'}).boundingBox();
      expect(heading.x+heading.width,'Modal title must not extend under close target').toBeLessThanOrEqual(close.x);
      await page.screenshot({path:`playwright-report/completion-tutor/qa/${width}-payout-modal.png`});
      await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
    }
  }
  expect(errors).toEqual([]);
});
