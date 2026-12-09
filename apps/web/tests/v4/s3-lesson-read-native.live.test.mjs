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
  const dbRows = (await db.query(`SELECT l.id,l.request_id,l.learner_id,l.tutor_id,l.status,l.starts_at,l.ends_at,
    COALESCE(l.learning_title_snapshot,d.name,u.display_name) AS search_term FROM public.lessons l
    LEFT JOIN public.disciplines d ON d.id=l.discipline_id LEFT JOIN public.users u ON u.id=l.learner_id
    WHERE l.request_id=$1 ORDER BY l.starts_at,l.id`, [requestId])).rows;
  expect(dbRows).toHaveLength(4);
  const ids = dbRows.map(row => row.id);
  const createdDescending = (await db.query('SELECT id FROM public.lessons WHERE request_id=$1 ORDER BY created_at DESC,id DESC', [requestId])).rows.map(row => row.id);
  const list = `/api/lessons?requestId=${requestId}&order=asc`;
  const detail = `/api/lessons/${lessons[0].id}`;
  for (const actor of [learner,tutor]) {
    const response = await actor.page.request.get(list, { headers: actor.headers });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/json');
    expect(response.headers()['cache-control']).toBe('private, no-store');
    const records = (await response.json()).data;
    expect(records.map(row => row.id)).toEqual(ids);
    expect(records.map(row => Date.parse(row.starts_at))).toEqual(dbRows.map(row => row.starts_at.getTime()));
    expect(records.map(row => row.status)).toEqual(dbRows.map(row => row.status));
    for (const expected of dbRows) {
      const result = await actor.page.request.get(`/api/lessons/${expected.id}`, { headers: actor.headers });
      expect(result.status()).toBe(200);
      expect(result.headers()['cache-control']).toBe('private, no-store');
      expect(await result.json()).toMatchObject({ id:expected.id, request_id:requestId, learner_id:expected.learner_id, tutor_id:expected.tutor_id, status:expected.status });
    }
    const get = (params, path = '/api/lessons') => actor.page.request.get(`${path}?${new URLSearchParams(params)}`, { headers: actor.headers });
    const checkList = async (params, expectedIds, meta) => {
      const result = await get({ requestId, order: 'asc', ...params });
      expect(result.status(), JSON.stringify(params)).toBe(200);
      const payload = await result.json();
      expect(payload.data.map(row => row.id)).toEqual(expectedIds);
      if (meta) expect(payload.meta).toEqual(meta);
    };
    await checkList({ page: 2, limit: 1 }, [ids[1]], { page: 2, limit: 1, hasMore: true });
    await checkList({ page: 10000, limit: 50 }, [], { page: 10000, limit: 50, hasMore: false });
    await checkList({ sort: 'created_at', order: 'desc' }, createdDescending);
    await checkList({ from: dbRows[1].starts_at.toISOString(), to: dbRows[2].starts_at.toISOString(),
      statuses: 'scheduled,in_progress,completed,cancelled,no_show', status: 'scheduled', relationshipId: requestId }, ids.slice(1, 3));
    await checkList({ relationshipId: ids[3], q: dbRows[3].search_term.slice(0, 20) }, [ids[3]]);
    await checkList({ status: 'cancelled' }, []);
    await checkList({ q: 'x'.repeat(100) }, []);
    const stats = await get({ summary: 'income' });
    expect(stats.status()).toBe(actor === tutor ? 200 : 403);
    if (actor === tutor) {
      const { summary } = await stats.json();
      expect(summary.months).toHaveLength(6);
      expect(summary.stats).toMatchObject({ activeLessons: 4, completedLessons: 0, eligibleLessons: 4, completionRate: 0 });
    }
    for (const params of [{ page: 0 }, { page: 10001 }, { limit: 0 }, { limit: 51 }, { order: 'invalid' },
      { from: '2030-01-01T09:00:00' }, { to: '2030-01-01' }, { from: '2030-01-02T00:00:00Z', to: '2030-01-01T00:00:00Z' },
      { from: '2030-01-01T00:00:00Z', to: '2031-01-03T00:00:00Z' }, { statuses: 'scheduled,scheduled' }, { statuses: 'invalid' },
      { requestId: 'invalid' }, { relationshipId: 'invalid' }, { q: 'x'.repeat(101) }, { summary: 'invalid' },
      { status: 'invalid' }, { sort: 'invalid' }, { unknown: '1' }]) {
      const result = await get(params);
      expect(result.status(), JSON.stringify(params)).toBe(400);
      expect(await result.json()).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.any(String) });
    }
    expect((await actor.page.request.get(`${detail}?unexpected=1`, { headers:actor.headers })).status()).toBe(400);
    expect((await actor.page.request.get('/api/lessons/invalid', { headers: actor.headers })).status()).toBe(400);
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
