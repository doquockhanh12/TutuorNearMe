import { expect, test } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';

const roles = [
  { username: 'minhanh', route: '/learner/post-class', open: 'Chỉnh sửa buổi học', title: 'Thời khóa biểu học tập' },
  { username: 'giabao', route: '/tutor/post-class', open: 'Chỉnh sửa thời khóa biểu', title: 'Thời khóa biểu giảng dạy' },
];

for (const role of roles) {
  for (const [width, height] of [[1440, 850], [390, 760]]) {
    test(`05:00 is view-only and 06:00 usable for ${role.username} at ${width}x${height}`, async ({page}) => {
      await page.setViewportSize({width, height});
      await resetDemo(page);
      await login(page, role.username, role.route);
      await page.getByRole('button', {name: role.open, exact: true}).click();
      const dialog = page.getByRole('dialog', {name: role.title});
      await expect(dialog).toBeVisible();

      const leadBand = dialog.locator('.weekly-timeline-axis-band.is-lead-in');
      await expect(leadBand.locator('.weekly-timeline-axis-main > span').first()).toHaveText('05:00');
      await expect(dialog.locator('.weekly-timeline-hour.is-lead-in')).toHaveCount(7);
      await expect(dialog.getByRole('button', {name: /05:00/})).toHaveCount(0);
      await expect(dialog.getByRole('button', {name: 'Mở chi tiết 06:00'})).toBeVisible();

      const geometry = await dialog.evaluate(el => {
        const header = el.querySelector('.weekly-timeline-corner').getBoundingClientRect();
        const fiveBand = el.querySelector('.weekly-timeline-axis-band.is-lead-in');
        const sixBand = el.querySelector('.weekly-timeline-axis-band:not(.is-lead-in)');
        const five = fiveBand.getBoundingClientRect();
        const six = sixBand.getBoundingClientRect();
        const fiveText = fiveBand.querySelector('.weekly-timeline-axis-main > span').getBoundingClientRect();
        const sixText = sixBand.querySelector('.weekly-timeline-axis-main > span').getBoundingClientRect();
        const firstDay = el.querySelector('.weekly-timeline-hour.is-lead-in');
        const nextDay = firstDay.nextElementSibling;
        return {headerBottom:header.bottom,fiveTop:five.top,fiveBottom:five.bottom,sixTop:six.top,
          bufferHeight:five.height,sixHeight:six.height,dayTop:firstDay.getBoundingClientRect().top,
          dayBottom:firstDay.getBoundingClientRect().bottom,
          nextDayTop:nextDay.getBoundingClientRect().top,
          labelLeftOffset:Math.abs(fiveText.left-sixText.left),
          leadClickable:getComputedStyle(firstDay).pointerEvents,
          sameBandStyle:getComputedStyle(fiveBand).borderTopColor===getComputedStyle(sixBand).borderTopColor};
      });
      console.log('FIVE_OCLOCK_ALIGNED', JSON.stringify({role:role.username,size:[width,height],geometry}));
      expect(geometry.fiveTop).toBeGreaterThanOrEqual(geometry.headerBottom-1);
      expect(geometry.sixTop).toBeCloseTo(geometry.fiveBottom, 0);
      expect(geometry.dayTop).toBeCloseTo(geometry.fiveTop, 0);
      expect(geometry.dayBottom).toBeCloseTo(geometry.sixTop, 0);
      expect(geometry.nextDayTop).toBeCloseTo(geometry.sixTop, 0);
      expect(geometry.bufferHeight).toBeCloseTo(geometry.sixHeight, 0);
      expect(geometry.labelLeftOffset).toBeLessThanOrEqual(2);
      expect(geometry.sameBandStyle).toBe(true);
      expect(geometry.leadClickable).toBe('none');

      await dialog.getByRole('button', {name:'Mở chi tiết 06:00'}).click();
      const collapse = dialog.getByRole('button', {name:'Thu gọn 06:00'});
      await expect(collapse).toBeVisible();
      await collapse.click();
      await expect(dialog.getByRole('button', {name:'Mở chi tiết 06:00'})).toBeVisible();
      await dialog.getByRole('button', {name:'Mở chi tiết 06:00'}).click();

      // The first editable target must begin at 06:00, never 05:xx.
      const firstSlot = dialog.getByRole('button', {name:/Thêm lịch rảnh .*06:00/}).first();
      await expect(firstSlot).toBeAttached();
      await firstSlot.click();
      await expect(dialog.locator('.learner-schedule-slot-pill').filter({hasText:'06:00'})).toHaveCount(1);
      await expect(dialog.locator('.learner-schedule-slot-pill').filter({hasText:'05:'})).toHaveCount(0);
    });
  }
}