import { expect, test } from '@playwright/test';
import { createDemoState } from '../../src/features/domain/demoDomain.js';
import { selectTutorIncome } from '../../src/features/domain/incomeSelectors.js';
import { resetDemo, login, fixedTime } from './demoHelpers.js';

for (const width of [1440,1024,390,320]) {
  test(`Persisted Learner calendar preserves snapshots and independent overlapping hit targets at ${width}px`, async ({ page }) => {
    const state = createDemoState(new Date('2026-09-28T06:00:00+07:00'));
    const base = state.lessons.find(lesson => lesson.learnerId === 'demo-learner');
    const records = [
      { ...base, id:'stitch-overlap-a', subject:'Kiểm thử A', date:'2026-10-06', start:1020, end:1110, status:'confirmed', sessionFee:123000 },
      { ...base, id:'stitch-overlap-b', subject:'Kiểm thử B', date:'2026-10-06', start:1050, end:1140, status:'confirmed', sessionFee:234000 },
      { ...base, id:'stitch-unknown-fee', subject:'Buổi chưa có học phí', date:'2026-10-07', start:1080, end:1125, status:'confirmed', sessionFee:null },
      { ...base, id:'stitch-fee-september', subject:'Học phí snapshot tháng 9', date:'2026-09-30', start:1080, end:1125, status:'completed', sessionFee:123000 },
    ];
    state.lessons.push(...records);
    await page.setViewportSize({width,height:900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await resetDemo(page,{state}); await login(page,'minhanh','/learner/schedule');
    await expect(page.getByRole('alert')).toContainText('Trùng lịch');
    const first=page.getByRole('button',{name:/Kiểm thử A.*2026-10-06/});
    const second=page.getByRole('button',{name:/Kiểm thử B.*2026-10-06/});
    const revealLane = async button => {
      await button.scrollIntoViewIfNeeded();
      await button.evaluate(node => {
        const scroll=node.closest('.weekly-timeline-scroll');
        scroll.scrollLeft += node.getBoundingClientRect().left - scroll.getBoundingClientRect().left - 82;
      });
      const visible=await button.evaluate(node=>{
        const clip=node.closest('.weekly-timeline-scroll').getBoundingClientRect(),rect=node.getBoundingClientRect();
        return {left:rect.left,right:rect.right,min:clip.left+78,max:clip.right-4};
      });
      expect(visible.left).toBeGreaterThanOrEqual(visible.min);
      expect(visible.right).toBeLessThanOrEqual(visible.max);
    };
    await first.scrollIntoViewIfNeeded();
    const a=await first.boundingBox(),b=await second.boundingBox();
    expect(a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y).toBe(false);
    expect(Math.min(a.width,b.width)).toBeGreaterThanOrEqual(110);
    for (const [button,fee] of [[first,'123.000'],[second,'234.000']]) {
      await revealLane(button);
      await button.click(); await expect(page.getByRole('dialog')).toContainText(fee); await page.keyboard.press('Escape');
    }
    await page.getByRole('button',{name:'Mở chi tiết 17:00',exact:true}).click();
    const expandedA=await first.boundingBox(),expandedB=await second.boundingBox();
    expect(expandedA.x+expandedA.width).toBeLessThanOrEqual(expandedB.x);
    await revealLane(first);
    await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo({top:0,left:0,behavior:'instant'});});
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
    await page.screenshot({path:`../../artifacts/learner-stitch/persisted-calendar-${width}.png`,fullPage:true,animations:'disabled'});
    await revealLane(second);
    await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo({top:0,left:0,behavior:'instant'});});
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
    await page.screenshot({path:`../../artifacts/learner-stitch/persisted-calendar-lane-b-${width}.png`,fullPage:true,animations:'disabled'});
    const scroller=page.locator('.weekly-timeline-scroll');
    for (const position of [0,.5,1]) await scroller.evaluate((node,position)=>{node.scrollTop=(node.scrollHeight-node.clientHeight)*position;node.scrollLeft=(node.scrollWidth-node.clientWidth)*position;},position);
    await page.screenshot({path:`../../artifacts/learner-stitch/persisted-calendar-end-${width}.png`,fullPage:true,animations:'disabled'});
    await page.getByRole('button',{name:/Buổi chưa có học phí.*2026-10-07/}).click();
    await expect(page.getByRole('dialog')).toContainText('Chưa có dữ liệu'); await page.keyboard.press('Escape');
    await page.reload();
    const restored=await page.evaluate(()=>JSON.parse(localStorage.getItem('tnm.demo.domain.v1')));
    for (const record of records) expect(restored.lessons.find(lesson=>lesson.id===record.id)).toMatchObject(record);
    const projection=selectTutorIncome(restored.lessons,base.tutorId,fixedTime);
    expect(projection.currentMonth.lessons.some(lesson=>lesson.id==='stitch-fee-september')).toBe(false);
    expect(projection.months.find(month=>month.key==='2026-09').lessons.find(lesson=>lesson.id==='stitch-fee-september').sessionFee).toBe(123000);
    await page.getByRole('button',{name:'Danh sách',exact:true}).click();
    const historical=page.locator('.lesson-card').filter({hasText:'Học phí snapshot tháng 9'});
    await historical.getByRole('button',{name:'Chi tiết & Hủy lịch'}).click();
    await expect(page.getByRole('dialog')).toContainText('123.000');
  });
}
