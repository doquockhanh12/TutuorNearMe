import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const fixture = await import('./s2-learner-direct-fixture.mjs');

test('API-087 API-088 participant lesson list and detail read with desktop error boundary', { timeout: 120000 }, async () => {
  const { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } = fixture;
  const requestId = await create(launchedOfferings[0], 'Đối chiếu lịch chính thức theo từng buổi.');
  await approve(requestId);
  await deposit(total);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(requestId);
  const dbRows = (await db.query('SELECT id,request_id,learner_id,tutor_id,status,starts_at,ends_at FROM public.lessons WHERE request_id=$1 ORDER BY starts_at,id', [requestId])).rows;
  expect(dbRows).toHaveLength(4);
  const list = `/api/lessons?requestId=${requestId}&order=asc`;
  const detail = `/api/lessons/${lessons[0].id}`;
  for (const actor of [learner,tutor]) {
    const response = await actor.page.request.get(list, { headers: actor.headers });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/json');
    const records = (await response.json()).data;
    expect(records.map(row => row.id)).toEqual(dbRows.map(row => row.id));
    expect(records.map(row => Date.parse(row.starts_at))).toEqual(dbRows.map(row => row.starts_at.getTime()));
    expect(records.map(row => row.status)).toEqual(dbRows.map(row => row.status));
    for (const expected of dbRows) {
      const result = await actor.page.request.get(`/api/lessons/${expected.id}`, { headers: actor.headers });
      expect(result.status()).toBe(200);
      expect(await result.json()).toMatchObject({ id:expected.id, request_id:requestId, learner_id:expected.learner_id, tutor_id:expected.tutor_id, status:expected.status });
    }
    expect((await actor.page.request.get('/api/lessons?order=invalid', { headers:actor.headers })).status()).toBe(400);
    expect((await actor.page.request.get(`${detail}?unexpected=1`, { headers:actor.headers })).status()).toBe(400);
  }
  const browser = tutor.context.browser();
  const guest = await browser.newContext({ baseURL:live.origin });
  const other = await browser.newContext({ baseURL:live.origin });
  try {
    await other.route('**/*',route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page = await other.newPage();
    const account = await seedAccount(db,'tutor','Gia sư ngoài phạm vi lịch',667);
    const headers = await signIn(page,account,'tutor','/tutor/requests');
    for (const path of [list,detail]) expect((await guest.request.get(path)).status()).toBe(401);
    const outside = await page.request.get(list,{headers});
    expect(outside.status()).toBe(200);
    expect((await outside.json()).data).toEqual([]);
    expect([403,404]).toContain((await page.request.get(detail,{headers})).status());
    expect([403,404]).toContain((await tutor.page.request.get('/api/lessons/' + randomUUID(),{headers:tutor.headers})).status());

    const tab = tutor.page;
    const detailReference = 'S3-CAL-DETAIL-503-REFERENCE';
    const detailRoute = url => url.pathname === detail;
    await tab.route(detailRoute, route => route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',message:'Không tải được chi tiết buổi học.',requestId:detailReference}}));
    await tab.goto(`/tutor/classes/${lessons[0].id}`);
    const panel = tab.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
    await expect(panel).toContainText(detailReference);
    await tab.unroute(detailRoute);
    await tab.clock.setFixedTime(dbRows[0].starts_at);
    await tab.goto('/tutor/timetable');
    const event = tab.locator('.weekly-timeline').getByRole('button',{name:new RegExp(dbRows[0].starts_at.toISOString().slice(0,10))});
    await expect(event).toHaveCount(1);
    await event.click();
    await expect(tab.getByRole('dialog').getByRole('link',{name:/Mở chi tiết lớp học/})).toHaveAttribute('href',new RegExp(lessons[0].id + '$'));
    await tab.getByRole('dialog').getByRole('button',{name:/Đóng/}).click();
    const reference = 'S3-CAL-READ-503-REFERENCE';
    await tab.route(url => url.pathname === '/api/lessons', route => route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',message:'Nguồn lịch chính thức tạm thời không phản hồi.',requestId:reference}}));
    await tab.reload();
    await expect(tab.getByRole('alert')).toContainText('Nguồn lịch chính thức tạm thời không phản hồi.');
    await expect(tab.locator('.weekly-timeline-block')).toHaveCount(0);
    await expect(tab.getByRole('alert')).toContainText(reference);
  } finally { await guest.close(); await other.close(); }
});
