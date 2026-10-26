import { test, expect } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';

const roles = [
  { username:'minhanh', route:'/learner/post-class', open:'Chỉnh sửa buổi học', title:'Thời khóa biểu học tập', confirm:'Xác nhận lịch học' },
  { username:'giabao', route:'/tutor/post-class', open:'Chỉnh sửa thời khóa biểu', title:'Thời khóa biểu giảng dạy', confirm:'Xác nhận lịch dạy' },
];

for (const role of roles) {
  test(`${role.username}: no lesson ends past 24:00, even after expanding 23:00`, async ({page}) => {
    await page.setViewportSize({width:1440,height:850});
    await resetDemo(page);
    await login(page, role.username, role.route);
    await page.getByRole('button', {name:role.open,exact:true}).click();
    const dialog = page.getByRole('dialog',{name:role.title});
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button',{name:'Mở chi tiết 23:00'}).click();
    await expect(dialog.getByRole('button',{name:'Thu gọn 23:00'})).toBeVisible();

    // 45-minute sessions: 23:15–24:00 is allowed; 23:20 and 23:40 are not.
    const available = dialog.getByRole('button',{name:/Thêm lịch rảnh .*23:15/}).first();
    const tooLate = dialog.getByRole('button',{name:/Thêm lịch rảnh .*23:40/}).first();
    await expect(available).toBeEnabled();
    await expect(tooLate).toBeDisabled();
    await expect(dialog.getByRole('button',{name:/Thêm lịch rảnh .*23:20/}).first()).toBeDisabled();
    await available.click();
    await expect(dialog.locator('.learner-schedule-slot-pill').filter({hasText:'23:15 – 24:00'})).toHaveCount(1);
    await expect(dialog.locator('.weekly-timeline-block.availability').filter({hasText:'24:25'})).toHaveCount(0);

    // Increasing duration must not leave a cross-midnight slot in the draft.
    await dialog.locator('#modal-duration-input').fill('60');
    await expect(dialog.getByRole('alert')).toContainText('vượt quá 24:00');
    await expect(dialog.locator('#modal-duration-input')).toHaveValue('45');
    await expect(dialog.locator('.learner-schedule-slot-pill').filter({hasText:'23:15 – 24:00'})).toHaveCount(1);

    await dialog.getByRole('button',{name:role.confirm,exact:true}).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.learner-post-slot-badge').filter({hasText:'23:15 – 24:00'})).toHaveCount(1);
  });
}
