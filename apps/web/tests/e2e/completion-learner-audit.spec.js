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
  await setup(page);
  await page.goto('/learner/schedule');
  const ownedCount=seed().lessons.filter(l=>l.learnerId==='demo-learner').length;
  await expect(page.locator('.stitch-schedule-metrics strong').nth(2)).toHaveText(String(ownedCount));
});

test('UI-COMP-L03 completed lesson cannot be cancelled by learner', async ({page}) => {
  await setup(page); await page.goto('/learner/schedule');
  await page.getByRole('button', {name:'Tuần trước'}).click();
  await page.locator('.weekly-timeline-block.lesson').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', {name:'Hủy buổi học này'})).toHaveCount(0);
});

test('UI-COMP-L04 refund without linked escrow never consumes unrelated class escrow', async ({page}) => {
  await setup(page); await page.goto('/learner/schedule');
  await page.getByRole('button', {name:'Tuần trước'}).click();
  await page.locator('.weekly-timeline-block.lesson').first().click();
  const before=await stateOf(page);
  await page.getByLabel('Lý do yêu cầu hoàn tiền').selectOption('Gia sư vắng mặt');
  await page.getByRole('button', {name:'Yêu cầu Hoàn tiền 100% vì Sự cố'}).click();
  const after=await stateOf(page);
  expect(after.escrowTransactions).toEqual(before.escrowTransactions);
  expect(after.wallets).toEqual(before.wallets);
});

test('UI-COMP-L05 insufficient balance cannot mark offer deposit successful', {
  annotation: { type: 'scope', description: 'In-chat offers are deferred to the later MVP with AI Core V2.' },
}, async ({page}) => {
  test.skip(true, 'In-chat offers are deferred to the later MVP.');
  const state=seed();state.wallets['demo-learner'].availableBalance=0;
  await setup(page,state);await page.goto('/messages');
  await page.locator('.offer-session-picker input[type="checkbox"]').nth(0).check();
  await page.locator('.offer-session-picker input[type="checkbox"]').nth(1).check();
  await page.getByRole('button',{name:'Đồng ý & Đặt cọc ngay'}).click();
  await page.getByRole('button',{name:'Xác nhận đặt cọc',exact:true}).click();
  await expect(page.locator('[data-testid="custom-offer-card"] [data-status="accepted"]')).toHaveCount(0);
  expect((await stateOf(page)).messages.find(m=>m.type==='custom_offer').offerData.status).toBe('pending');
});

test('UI-COMP-L06 paid offer produces linked shared lessons visible to Tutor', async ({page}) => {
  test.skip(true, 'In-chat offers are deferred to the later MVP with AI Core V2.');
  await setup(page); await page.goto('/messages');
  const before=await stateOf(page);const offer=before.messages.find(m=>m.type==='custom_offer');
  await page.locator('.offer-session-picker input[type="checkbox"]').nth(0).check();
  await page.locator('.offer-session-picker input[type="checkbox"]').nth(1).check();
  await page.getByRole('button',{name:'Đồng ý & Đặt cọc ngay'}).click();
  await page.getByRole('button',{name:'Xác nhận đặt cọc',exact:true}).click();
  const after=await stateOf(page);
  const newEscrow=after.escrowTransactions.find(e=>!before.escrowTransactions.some(old=>old.id===e.id));
  expect(newEscrow,'Successful payment must create canonical escrow').toBeTruthy();
  await page.goto('/learner/dashboard');await logout(page);
  await login(page,'giabao','/tutor/timetable');
  const tutorState=await stateOf(page);
  expect(tutorState.lessons.filter(l=>l.escrowId===newEscrow.id||l.offerId===offer.id||l.messageId===offer.id)).toHaveLength(offer.offerData.sessionsCount);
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

test('UI-COMP-L09 newly submitted class awaits Admin moderation', async ({page}) => {
  await setup(page);await page.goto('/learner/post-class');
  await page.getByRole('button',{name:/Trực tuyến/}).click();
  await page.locator('#class-goal').fill('Củng cố kiến thức cơ bản.');
  await page.locator('#class-schedule').fill('Hai buổi tối mỗi tuần.');
  const before=await stateOf(page);
  await confirmLearnerPost(page);
  const created=(await stateOf(page)).classPosts.find(p=>!before.classPosts.some(old=>old.id===p.id));
  expect(created).toBeTruthy();expect(created.moderationStatus).toBe('pending');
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
  const card=page.locator('#tutor-card-mai-anh');
  const cardBox=await card.boundingBox();const linkBox=await card.getByRole('link',{name:'Xem hồ sơ'}).boundingBox();
  expect(linkBox.x+linkBox.width,'Profile CTA must not clip inside narrow split-list').toBeLessThanOrEqual(cardBox.x+cardBox.width);
});

test('UI-COMP-L15 learner profile full name is non-editable, shortcut bar is removed, and contact change requires OTP verification', async ({page}) => {
  await setup(page);await page.goto('/learner/dashboard');
  await expect(page.locator('.learner-dashboard-shortcuts')).toHaveCount(0);
  await page.getByRole('button', { name: 'Chỉnh sửa' }).click();
  const nameInput = page.getByLabel('Họ và tên');
  await expect(nameInput).toBeDisabled();
  await page.getByLabel('Email *').fill('minhanh.new@example.com');
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('minhanh.new@example.com')).toBeVisible();
  await page.locator('#verify-otp-input').fill('000000');
  await page.getByRole('button', { name: 'Xác thực & Lưu thay đổi' }).click();
  await expect(page.getByRole('alert')).toContainText('Mã xác thực OTP chưa đúng');
  await page.locator('#verify-otp-input').fill('123456');
  await page.getByRole('button', { name: 'Xác thực & Lưu thay đổi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Đã xác thực và cập nhật thông tin liên hệ thành công!');
  await expect(page.getByText('minhanh.new@example.com')).toBeVisible();
});
