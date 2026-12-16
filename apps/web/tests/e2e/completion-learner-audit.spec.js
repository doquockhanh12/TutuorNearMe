import { test, expect } from '@playwright/test';
import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
import { resetDemo, login, logout, fixedTime, confirmLearnerPost } from './demoHelpers.js';

const seed = () => createDemoState(fixedTime);
async function stateOf(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
}
async function setup(page, state = seed(), user = null) {
  await resetDemo(page, { state, ...(user ? {user} : {}) });
  if (user) await page.goto('/learner/dashboard');
  else await login(page, 'minhanh', '/learner/dashboard');
}

test('UI-COMP-L01 Learner notifications open with messaging deferred', async ({page}) => {
  await setup(page);
  await expect(page.getByRole('button', {name:'Mở cửa sổ trò chuyện'})).toHaveCount(0);
  await page.getByRole('button', {name:'Thông báo', exact:true}).click();
  await expect(page.getByLabel('Thông báo của bạn')).toBeVisible();
});

test('UI-COMP-L02 secondary learner cannot see another account class posts', async ({page}) => {
  const state=seed(); const user=state.users.find(u=>u.id==='user-learner-active-2');
  await setup(page,state,user);
  await page.goto('/learner/my-classes');
  await expect(page.locator('a[href="/learner/classes/post-101"]')).toHaveCount(0);
  await page.goto('/learner/classes/post-101');
  await expect(page.getByRole('heading',{name:'Không tìm thấy lớp học'})).toBeVisible();
});

test('UI-COMP-L02 a legacy conversation link does not render private chat', async ({page}) => {
  const state=seed(); const user=state.users.find(u=>u.id==='user-learner-active-2');
  await setup(page,state,user);await page.goto('/messages');
  await expect(page).toHaveURL(/\/learner\/dashboard$/);
  await expect(page.locator('.chat-thread-item')).toHaveCount(0);
});

test('UI-COMP-L02 unauthenticated visitor cannot read private seeded chat', async ({page}) => {
  const state=seed();await resetDemo(page,{state});await page.goto('/login');
  const trigger=page.getByRole('button',{name:'Mở cửa sổ trò chuyện'});
  if (await trigger.count()) await trigger.click();
  const privateText=state.messages.find(m=>m.type==='text').text;
  await expect(page.getByText(privateText,{exact:true})).toHaveCount(0);
});

test('UI-COMP-L02 learner schedule only shows owned lesson IDs, not unowned history', async ({page}) => {
  const state = seed();
  const owned = state.lessons.find(l => l.learnerId === 'demo-learner' && l.date === '2026-10-05' && l.status === 'confirmed');
  expect(owned).toBeTruthy();
  state.lessons.push({...owned, id:'isolation-other-lesson', learnerId:'isolation-other-learner', subject:'PRIVATE-OTHER-LESSON'});
  await setup(page, state);
  await page.goto('/learner/schedule');
  const calendar = page.locator('.weekly-timeline');
  await expect(calendar.getByRole('button', {name:/Toán/}).first()).toBeVisible();
  await expect(calendar.getByRole('button', {name:/PRIVATE-OTHER-LESSON/})).toHaveCount(0);
});

test('UI-COMP-L03 completed lesson cannot be cancelled by learner', async ({page}) => {
  await setup(page); await page.goto('/learner/schedule');
  await page.getByRole('button', {name:'Tuần trước'}).click();
  await page.locator('.weekly-timeline-block.lesson').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', {name:'Hủy buổi học này'})).toHaveCount(0);
});

test('UI-COMP-L04 refund without linked escrow never consumes unrelated class escrow', async ({page}) => {
  const state=seed();
  const lesson=state.lessons.find(l=>l.id==='seed-0' && l.learnerId==='demo-learner');
  expect(lesson).toMatchObject({date:'2026-10-05', start:900, end:945});
  await resetDemo(page,{state,referenceTime:new Date('2026-10-05T15:20:00+07:00')});
  await login(page,'minhanh','/learner/schedule');
  const before=await stateOf(page);
  expect(before.escrowTransactions.some(e=>e.id===lesson.escrowId && Boolean(lesson.escrowId)
    || e.lessonId===lesson.id || e.lessonIds?.includes(lesson.id))).toBe(false);
  await page.locator('.weekly-timeline').getByRole('button',{name:/Toán.*2026-10-05.*15:00–15:45/}).click();
  await page.getByLabel('Lý do phản ánh sự cố').selectOption('Gia sư trễ từ 15 phút');
  await page.getByRole('button', {name:'Gửi phản ánh & yêu cầu xem xét'}).click();
  const notice=page.getByRole('dialog').getByRole('alert');
  await expect(notice).toContainText('Chưa ghi nhận phản ánh vì buổi học chưa có thông tin ký quỹ.');
  const appeal=notice.getByRole('link',{name:'Mở khiếu nại'});
  await expect(appeal).toHaveAttribute('href', /\/appeals\?source=lesson_incident/);
  await appeal.click();
  await expect(page).toHaveURL(/\/appeals\?/);
  expect(new URL(page.url()).searchParams.get('targetId')).toBe(lesson.id);
  const after=await stateOf(page);
  expect(after.escrowTransactions).toEqual(before.escrowTransactions);
  expect(after.wallets).toEqual(before.wallets);
});

// Current MVP: in-chat offers are unavailable. Assert the safe redirect and
// preserve balance/ownership checks through the supported class workspace.
test('UI-COMP-L05 deferred offer cannot consume an insufficient learner balance', async ({page}) => {
  const state = seed(); state.wallets['demo-learner'].availableBalance = 0;
  await setup(page, state);
  const before = await stateOf(page);
  await page.goto('/messages');
  await expect(page).toHaveURL(/\/learner\/dashboard$/);
  await expect(page.locator('.floating-chat-container, [data-testid="custom-offer-card"]')).toHaveCount(0);
  await page.goto('/learner/my-classes');
  await expect(page.locator('main')).toBeVisible();
  const after = await stateOf(page);
  expect(after.wallets['demo-learner'].availableBalance).toBe(0);
  expect(after.escrowTransactions).toEqual(before.escrowTransactions);
  expect(after.lessons).toEqual(before.lessons);
});

test('UI-COMP-L06 deferred offer leaves class applicants visible without creating lessons or escrow', async ({page}) => {
  await setup(page);
  const before = await stateOf(page);
  await page.goto('/messages');
  await expect(page).toHaveURL(/\/learner\/dashboard$/);
  await expect(page.locator('.floating-chat-container, [data-testid="custom-offer-card"]')).toHaveCount(0);
  await page.goto('/learner/my-classes');
  await page.getByRole('button', {name:/hồ sơ ứng tuyển/}).first().click();
  await expect(page.locator('.learner-application').filter({hasText:'Trần Gia Bảo'})).toBeVisible();
  const after = await stateOf(page);
  expect(after.lessons).toEqual(before.lessons);
  expect(after.escrowTransactions).toEqual(before.escrowTransactions);
  expect(after.wallets).toEqual(before.wallets);
});

test('UI-COMP-L07 lesson modal supports keyboard Escape and focus return', async ({page}) => {
  await setup(page);await page.goto('/learner/schedule');
  await page.getByRole('button', {name:'Tuần trước'}).click();
  const trigger=page.locator('.weekly-timeline-block-content').first();
  await trigger.click();await expect(page.getByRole('dialog')).toBeVisible();
  await expect.poll(()=>page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('UI-COMP-L08 proposal profile agrees with canonical public tutor university', async ({page}) => {
  await setup(page);await page.goto('/learner/my-classes');
  await page.getByRole('button',{name:/hồ sơ ứng tuyển/}).first().click();
  const profile=seed().profiles.find(p=>p.id==='quoc-bao');
  const candidate=page.locator('.learner-application').filter({hasText:'Trần Gia Bảo'});
  await expect(candidate).toContainText(profile.university);
});

test('UI-COMP-L09 eligible class without a review signal is published for tutor discovery', async ({page}) => {
  await setup(page);await page.goto('/learner/post-class');
  await page.getByTestId('autofill-student-profile-btn').click();
  await page.getByTestId('learner-guardian-consent-checkbox').check();
  await page.getByRole('button',{name:/Trực tuyến/}).click();
  const goal = 'Củng cố kiến thức cơ bản và luyện tập đều đặn.';
  await page.locator('#class-goal').fill(goal);
  const before=await stateOf(page);
  await confirmLearnerPost(page);
  const created=(await stateOf(page)).classPosts.find(p=>!before.classPosts.some(old=>old.id===p.id));
  expect(created).toMatchObject({learnerId:'demo-learner', status:'open', moderationStatus:'approved', learningGoal:goal,
    durationWeeks:4, sessionsPerWeek:2, totalSessions:8});
  await logout(page);
  await login(page, 'giabao', '/tutor/find-students');
  const card = page.locator('.tutor-find__class').filter({hasText:goal});
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', {name:'Ứng tuyển nhận lớp', exact:true})).toBeVisible();
});

test('UI-COMP-L10 selecting a candidate preserves pending funding without chat', async ({page}) => {
  const state=seed();
  const post=state.classPosts.find(post=>post.learnerId==='demo-learner');
  const candidateData=state.proposals.find(candidate=>candidate.classPostId===post.id&&candidate.tutorId==='demo-tutor');
  post.budgetMode='fixed'; candidateData.proposedFee=post.budgetAmount;
  await setup(page,state); await page.goto('/learner/my-classes');
  await page.getByRole('button',{name:/hồ sơ ứng tuyển/}).first().click();
  const candidate=page.locator('.learner-application').filter({hasText:'Trần Gia Bảo'});
  await expect(candidate.getByRole('button',{name:'Nhắn tin phỏng vấn'})).toHaveCount(0);
  await candidate.getByRole('button',{name:'Chọn gia sư này'}).click();
  await expect(page.getByText('Đã chọn ứng viên. Lớp đang chờ xác nhận giữ học phí.')).toBeVisible();
  await expect(page.getByRole('link',{name:'Mở hội thoại'})).toHaveCount(0);
  expect((await stateOf(page)).classPosts.find(item=>item.id===post.id).status).toBe('awaiting_deposit');
});

test('UI-COMP-L11 a legacy messages URL returns the mobile Learner to their dashboard', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page);await page.goto('/messages?thread=legacy');
  await expect(page).toHaveURL(/\/learner\/dashboard$/);
  await expect(page.getByRole('textbox',{name:'Nội dung tin nhắn'})).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  test(`UI-COMP-L11 confirmed class has no messaging controls in ${theme}`, async ({page}) => {
    await setup(page);
    await page.evaluate((mode) => localStorage.setItem('tnm.theme', mode), theme);
    await page.goto('/learner/classes/post-104');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('heading', {name:/IELTS/, level:1})).toBeVisible();
    await expect(page.getByRole('button', {name:/Nhắn tin gia sư|Nhắn tin bộ phận hỗ trợ/})).toHaveCount(0);
    await page.getByRole('link', {name:'Trung tâm trợ giúp', exact:true}).click();
    await expect(page).toHaveURL(/\/help$/);
  });
}

test('UI-COMP-L12 mobile post-class Next control stays entirely inside form', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page);await page.goto('/learner/post-class');
  await page.evaluate(()=>document.fonts.ready);
  const next=page.getByRole('button',{name:'Tiếp tục: Kiểm tra & Đăng tin'});
  const box=await next.boundingBox();
  expect(box.x+box.width,'Full label and arrow must not clip outside the viewport').toBeLessThanOrEqual(390);
});

test('UI-COMP-L13 mobile lesson dialog opens without a chat launcher', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page);await page.goto('/learner/schedule');
  await page.getByRole('button', {name:'Tuần trước'}).click();
  await page.locator('.weekly-timeline-block.lesson').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button',{name:'Mở cửa sổ trò chuyện', includeHidden:true})).toHaveCount(0);
});

test('UI-COMP-L14 mobile tutor profile CTA remains fully inside its card', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page);await page.goto('/learner/search');
  await expect(page.getByLabel('Bán kính')).toBeDisabled();
  await expect(page.locator('.tutor-map')).toHaveCount(0);
  await page.evaluate(()=>document.fonts.ready);
  const card=page.getByRole('region',{name:'Kết quả tìm gia sư'}).getByRole('article')
    .filter({has:page.getByRole('img',{name:'Ảnh minh họa hồ sơ Nguyễn Mai Anh'})}).first();
  const cardBox=await card.boundingBox();const linkBox=await card.getByRole('link',{name:'Xem chi tiết lớp'}).boundingBox();
  expect(linkBox.x,'Profile CTA must begin inside the card').toBeGreaterThanOrEqual(cardBox.x);
  expect(linkBox.x+linkBox.width,'Profile CTA must not clip inside narrow split-list').toBeLessThanOrEqual(cardBox.x+cardBox.width);
});

test('UI-COMP-L15 learner profile full name is non-editable, shortcut bar is removed, and contact change requires OTP verification', async ({page}) => {
  const state = seed();
  const user = state.users.find(item => item.id === 'demo-learner');
  expect(user.identityVerificationStatus).toBe('verified');
  await setup(page, state, user);await page.goto('/learner/dashboard');
  await expect(page.locator('.learner-dashboard-shortcuts')).toHaveCount(0);
  await page.goto('/learner/profile');
  await page.getByRole('button', { name: 'Chỉnh sửa' }).click();
  const nameInput = page.getByRole('textbox', {name:/Họ và tên \*/});
  await expect(nameInput).not.toBeEditable();
  await expect(nameInput).toHaveValue(user.fullName);
  await page.getByLabel('Email *').fill('minhanh.new@example.com');
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('minhanh.new@example.com')).toBeVisible();
  await page.getByLabel('Mã OTP 6 chữ số').fill('000000');
  await page.getByRole('button', { name: 'Xác thực & Lưu', exact:true }).click();
  await expect(page.getByRole('alert')).toContainText('Mã OTP chưa đúng');
  await page.clock.fastForward(1000);
  await page.getByLabel('Mã OTP 6 chữ số').fill('123456');
  await page.getByRole('button', { name: 'Xác thực & Lưu', exact:true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status').filter({hasText:'Đã xác thực OTP và cập nhật thông tin liên hệ thành công.'})).toBeVisible();
  await expect(page.getByText('minhanh.new@example.com')).toBeVisible();
  await page.reload();
  await page.getByRole('button', {name:'Chỉnh sửa'}).click();
  await expect(page.getByRole('textbox', {name:/Họ và tên \*/})).not.toBeEditable();
  await expect(page.getByRole('textbox', {name:/Họ và tên \*/})).toHaveValue(user.fullName);
  await expect(page.getByLabel('Email *')).toHaveValue('minhanh.new@example.com');
});
