import { expect, test } from '@playwright/test';
import { login, resetDemo } from './demoHelpers.js';

// All three schedule surfaces share the same WeeklyTimeline 05:00 visual buffer.
// 05:00 is display-only; real sessions begin at 06:00.
const routes = [
  { username:'minhanh', route:'/learner/schedule', readonly:false },
  { username:'giabao', route:'/tutor/timetable', readonly:true },
];
for (const role of routes) {
  for (const viewport of [{width:1440,height:850},{width:390,height:760}]) {
    test(`${role.route} matches post-class 05:00 row at ${viewport.width}x${viewport.height}`, async ({page}) => {
      await page.setViewportSize(viewport);
      await resetDemo(page);
      await login(page,role.username,role.route);
      const board=page.locator('.teaching-timetable .weekly-timeline').first();
      await expect(board).toBeVisible();
      await expect(board.locator('.weekly-timeline-axis-band.is-lead-in')).toHaveCount(1);
      await expect(board.locator('.weekly-timeline-axis-band.is-lead-in .weekly-timeline-axis-main span').first()).toHaveText('05:00');
      await expect(board.locator('.weekly-timeline-hour.is-lead-in')).toHaveCount(7);
      await expect(board.locator('.weekly-timeline-axis-band:not(.is-lead-in)').first().locator('.weekly-timeline-axis-main span').first()).toHaveText('06:00');

      const geometry=await board.evaluate(el => {
        const five=el.querySelector('.weekly-timeline-axis-band.is-lead-in');
        const six=el.querySelector('.weekly-timeline-axis-band:not(.is-lead-in)');
        const cols=[...el.querySelectorAll('.weekly-timeline-column')];
        const firstHour=cols[0].querySelector('.weekly-timeline-hour.is-lead-in');
        const secondHour=cols[0].querySelector('.weekly-timeline-hour:not(.is-lead-in)');
        const firstLabel=five.querySelector('.weekly-timeline-axis-main span').getBoundingClientRect();
        const secondLabel=six.querySelector('.weekly-timeline-axis-main span').getBoundingClientRect();
        return {
          leadHeight:five.offsetHeight, leadTop:five.offsetTop,
          sixTop:six.offsetTop, sixHeight:six.offsetHeight,
          dayLeadTop:firstHour.offsetTop, dayLeadHeight:firstHour.offsetHeight,
          daySixTop:secondHour.offsetTop,
          labelXOffset:Math.abs(firstLabel.x-secondLabel.x),
          firstBlockTop:cols[0].querySelector('.weekly-timeline-block')?.offsetTop ?? null,
        };
      });
      console.log('SYNC_TIMETABLE_GEOMETRY',JSON.stringify({route:role.route,viewport,geometry}));
      expect(geometry.leadTop).toBe(0);
      expect(geometry.leadHeight).toBe(geometry.sixHeight);
      expect(geometry.sixTop).toBe(geometry.leadHeight);
      expect(geometry.dayLeadTop).toBe(0);
      expect(geometry.dayLeadHeight).toBe(geometry.leadHeight);
      expect(geometry.daySixTop).toBe(geometry.leadHeight);
      expect(geometry.labelXOffset).toBeLessThanOrEqual(2);
      if (geometry.firstBlockTop !== null) expect(geometry.firstBlockTop).toBeGreaterThanOrEqual(geometry.leadHeight);

      if(role.readonly) {
        await expect(board.locator('.weekly-timeline-day-head button')).toHaveCount(0);
        await expect(board.locator('.weekly-timeline-time-target')).toHaveCount(0);
        await expect(board.locator('.weekly-timeline-axis-main button')).toHaveCount(18);
      }
      await expect(page.getByRole('button',{name:'Tuần sau'})).toBeVisible();
    });
  }
}
