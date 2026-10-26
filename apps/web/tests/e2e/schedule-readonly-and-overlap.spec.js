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
  await expect(calendar.locator('.weekly-timeline-axis-main button')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-time-target')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-remove')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-block-content button')).toHaveCount(0);
  await expect(calendar.locator('button')).toHaveCount(0);

  // A regular click and pointer movement on a lesson cannot open an editor.
  if (before > 0) {
    const block = calendar.locator('.weekly-timeline-block').first();
    await block.scrollIntoViewIfNeeded();
    await block.click({force:true});
    await expect(page.locator('.lesson-detail-modal')).toHaveCount(0);
    await expect(calendar.locator('.weekly-timeline-block')).toHaveCount(before);
  }
  await page.getByRole('button', {name:'Tuần sau'}).click();
  await expect(calendar).toBeVisible();
  await expect(calendar.locator('button')).toHaveCount(0);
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
    const mondayOverlap=dialog.getByRole('button',{name:'Thêm lịch rảnh 2026-11-02 18:15'});
    const mondayAdjacent=dialog.getByRole('button',{name:'Thêm lịch rảnh 2026-11-02 18:45'});
    const tuesdayFree=dialog.getByRole('button',{name:'Thêm lịch rảnh 2026-11-03 18:15'});
    await expect(mondayOverlap).toBeDisabled();
    await expect(mondayAdjacent).toBeEnabled();
    await expect(tuesdayFree).toBeEnabled();
    await mondayAdjacent.click();
    await expect(dialog.locator('.learner-schedule-slot-pill').filter({hasText:'18:45 – 19:30'})).toHaveCount(1);
    // A session that intersects either neighbor is still rejected.
    await expect(dialog.getByRole('button',{name:'Thêm lịch rảnh 2026-11-02 18:50'})).toBeDisabled();
    await dialog.locator('#modal-duration-input').fill('60');
    await expect(dialog.getByRole('alert')).toContainText('trùng nhau');
    await expect(dialog.locator('#modal-duration-input')).toHaveValue('45');
  });
}
