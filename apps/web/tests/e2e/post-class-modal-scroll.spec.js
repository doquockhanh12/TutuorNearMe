import { expect, test } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';

// Real wheel regression: the modal itself scrolls continuously past 16:00
// to 24:00. The timetable keeps its independent horizontal overflow.
for (const [width, height] of [[1740, 858], [1160, 525], [390, 760], [5000, 2260]]) {
  test(`post-class modal can wheel past 16:00 to 24:00 at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await resetDemo(page);
    await login(page, 'minhanh', '/learner/post-class');
    await page.getByRole('button', { name: /Chỉnh sửa buổi học/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Thời khóa biểu học tập' });
    await expect(dialog).toBeVisible();

    const atStart = await dialog.evaluate(el => {
      const b = el.getBoundingClientRect();
      const grid = el.querySelector('.weekly-timeline-scroll');
      return {
        scrollMax: el.scrollHeight - el.clientHeight,
        gridScrollMax: grid.scrollHeight - grid.clientHeight,
        gridHorizontalMax: grid.scrollWidth - grid.clientWidth,
        scrollbarOverflow: getComputedStyle(el).overflowY,
        gridOverflowY: getComputedStyle(grid).overflowY,
        top: b.top, bottom: b.bottom, viewportHeight: innerHeight
      };
    });
    expect(atStart.top).toBeGreaterThanOrEqual(0);
    expect(atStart.bottom).toBeLessThanOrEqual(height + 1);
    expect(atStart.scrollbarOverflow).toBe('scroll');
    expect(atStart.gridOverflowY).toBe('hidden');
    expect(atStart.gridScrollMax).toBe(0);
    if (height < 1000) expect(atStart.scrollMax).toBeGreaterThan(0);

    // Wheel *over* the timetable, not by assigning scrollTop directly.
    // This catches events trapped by nested scroll containers.
    const b = await dialog.boundingBox();
    await page.mouse.move(b.x + b.width / 2, Math.min(b.y + b.height - 30, height - 40));
    await page.mouse.wheel(0, 1700);
    if (atStart.scrollMax > 0) {
      await expect.poll(() => dialog.evaluate(el => el.scrollTop), {timeout:3000}).toBeGreaterThan(0);
    }

    await page.mouse.wheel(0, 1700);
    if (atStart.scrollMax > 0) {
      await expect.poll(() => dialog.evaluate(el => el.scrollTop >= el.scrollHeight - el.clientHeight - 2)).toBe(true);
    }

    const atEnd = await dialog.evaluate(el => {
      const last = el.querySelector('.weekly-timeline-end').getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return {
        position: el.scrollTop, scrollMax: el.scrollHeight - el.clientHeight,
        lastTop: last.top, lastBottom: last.bottom,
        modalBottom: bounds.bottom, viewportHeight: innerHeight,
        lastVisible: last.top >= bounds.top && last.bottom <= bounds.bottom
      };
    });
    console.log('MODAL_WHEEL_24H', JSON.stringify({size:[width,height],atStart,atEnd}));
    expect(atEnd.lastVisible).toBe(true);
    expect(atEnd.lastBottom).toBeLessThanOrEqual(height + 1);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
}
