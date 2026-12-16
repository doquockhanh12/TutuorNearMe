import { expect, test } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';

test('official Tutor timetable can only be viewed, not edited', async ({page}) => {
  await page.setViewportSize({width:1440,height:850});
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/timetable');
  const calendar = page.getByRole('region', {name:/Lịch dạy chính thức của gia sư/});
  await expect(calendar).toBeVisible();

  const before = await calendar.locator('.weekly-timeline-block').count();
  await expect(page.getByRole('button', {name:'Mở lịch rảnh'})).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-day-head button')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-axis-main button')).toHaveCount(18);
  await expect(calendar.locator('.weekly-timeline-time-target')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-remove')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-block-content button')).toHaveCount(0);
  // Total buttons = 18 axis expand buttons + lesson block buttons
  await expect(calendar.locator('button')).toHaveCount(18 + before);

  // A regular click on a lesson opens lesson details/completion, NOT a schedule editor
  if (before > 0) {
    const block = calendar.locator('.weekly-timeline-block').first();
    await block.scrollIntoViewIfNeeded();
    await block.click({force:true});
    // Schedule editor dialogs remain strictly absent
    await expect(page.locator('.schedule-confirm, .tutor-availability-dialog')).toHaveCount(0);
    await expect(calendar.locator('.weekly-timeline-block')).toHaveCount(before);
    // Close the lesson detail dialog
    const closeBtn = page.getByRole('button', { name: 'Đóng chi tiết lớp học' });
    if (await closeBtn.isVisible()) await closeBtn.click();
  }
  await page.getByRole('button', {name:'Tuần sau'}).click();
  await expect(calendar).toBeVisible();
  const nextCount = await calendar.locator('.weekly-timeline-block').count();
  await expect(calendar.locator('button')).toHaveCount(18 + nextCount);
});

for (const role of [
  {user:'minhanh',route:'/learner/post-class',open:'Chỉnh sửa buổi học',title:'Thời khóa biểu học tập'},
  {user:'giabao',route:'/tutor/post-class',open:'Chỉnh sửa thời khóa biểu',title:'Thời khóa biểu giảng dạy'},
]) {
  test(`${role.user}: overlapping weekly slots cannot be selected`, async ({page}) => {
    await page.setViewportSize({width:1440,height:850});
    await resetDemo(page);
    await login(page,role.user,role.route);
    await page.getByRole('button',{name:role.open,exact:true}).click();
    const dialog=page.getByRole('dialog',{name:role.title});
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button',{name:'Mở chi tiết 18:00'}).click();
    const mondayOverlap=dialog.getByRole('button',{name:'Thêm lịch rảnh T2 18:15',exact:true});
    const mondayAdjacent=dialog.getByRole('button',{name:'Thêm lịch rảnh T2 18:45',exact:true});
    const tuesdayFree=dialog.getByRole('button',{name:'Thêm lịch rảnh T3 18:15',exact:true});
    await expect(mondayOverlap).toBeDisabled();
    await expect(mondayAdjacent).toBeEnabled();
    await expect(tuesdayFree).toBeEnabled();
    await mondayAdjacent.click();
    await expect(dialog.locator('.learner-schedule-slot-pill').filter({hasText:'18:45 – 19:30'})).toHaveCount(1);
    // A session that intersects either neighbor is still rejected.
    await expect(dialog.getByRole('button',{name:'Thêm lịch rảnh T2 18:50',exact:true})).toBeDisabled();
    await dialog.locator('#modal-duration-input').fill('60');
    await expect(dialog.getByRole('alert')).toContainText('trùng nhau');
    await expect(dialog.locator('#modal-duration-input')).toHaveValue('45');
  });
}
