import { expect, test } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';

// Regression: expanding 06:00 must not move its label/minus button under the sticky header.
for (const [width, height] of [[1740, 850], [390, 760]]) {
  test(`expanded 06:00 stays visible and clickable at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/post-class');
    await page.getByRole('button', { name: /Chỉnh sửa buổi học/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Thời khóa biểu học tập' });
    await expect(dialog).toBeVisible();
    const expand = dialog.getByRole('button', { name: 'Mở chi tiết 06:00' });
    await expand.click();
    const collapse = dialog.getByRole('button', { name: 'Thu gọn 06:00' });
    await expect(collapse).toBeVisible();
    const positions = await collapse.evaluate(button => {
      const main = button.closest('.weekly-timeline-axis-main');
      const header = button.closest('.weekly-timeline').querySelector('.weekly-timeline-corner');
      const minor = main.parentElement.querySelector('.weekly-timeline-minor-label');
      const control = main.getBoundingClientRect();
      const h = header.getBoundingClientRect();
      const b = button.getBoundingClientRect();
      const m = minor.getBoundingClientRect();
      const at = document.elementFromPoint(b.left+b.width/2, b.top+b.height/2);
      return { headerBottom:h.bottom, mainTop:control.top, mainBottom:control.bottom, buttonTop:b.top,
        firstMinorTop:m.top, covered: !button.contains(at) && at !== button,
        clickedElement: at?.className?.baseVal ?? at?.className ?? '' };
    });
    console.log('FIRST_HOUR_GEOMETRY', JSON.stringify({viewport:[width,height], positions}));
    expect(positions.mainTop, '06:00 overlaps sticky header').toBeGreaterThanOrEqual(positions.headerBottom-1);
    expect(positions.firstMinorTop, '06:05 overlaps 06:00').toBeGreaterThanOrEqual(positions.mainBottom-1);
    expect(positions.covered, '06:00 minus button obstructed').toBe(false);
    await collapse.click();
    await expect(dialog.getByRole('button', { name: 'Mở chi tiết 06:00' })).toBeVisible();
  });
}