import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('API-094..097 native HOME read scope, bytes, versions, pagination and desktop CTA', { timeout: 120_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra quyền tải và phiên bản bài tập.');
  await approve(id);
  await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const base = `/api/lessons/${lessons[0].id}/materials`;
  const outsiderContext = await learner.context.browser().newContext({ baseURL: live.origin });
  const guest = await learner.context.browser().newContext({ baseURL: live.origin });
  await outsiderContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const outsiderPage = await outsiderContext.newPage();
  const outsiderHeaders = await signIn(outsiderPage, await seedAccount(db, 'learner', 'Học viên ngoài lớp', 687), 'learner', '/requests');
  const originalFetch = globalThis.fetch;
  const bucket = 'lesson-materials-private', objects = new Map();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound storage request');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    const prefix = `/storage/v1/object/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return originalFetch(input, options);
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (options.method === 'POST') {
      if (objects.has(key)) return new Response(null, { status: 409 });
      const bytes = Buffer.from(options.body);
      await db.query('INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4)', [bucket, key, JSON.stringify({ size: bytes.length }), randomUUID()]);
      objects.set(key, bytes); return new Response(null, { status: 200 });
    }
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
    throw new Error('Unexpected local storage operation');
  };
  const file = text => ({ name: 'work.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  const failureTexts = [];
  async function injectFailure(page,path,reference,trigger) {
    const match = url => url.pathname === path;
    await page.route(match,route=>route.fulfill({status:500,headers:{'X-Request-Id':reference},json:{statusCode:500,code:'INTERNAL_ERROR',message:'Nguồn bài tập tạm thời không phản hồi.',requestId:reference}}));
    try {
      const response = page.waitForResponse(result=>new URL(result.url()).pathname===path && result.status()===500);
      await trigger(); await response;
      const alert=page.getByRole('alert').filter({hasText:'Nguồn bài tập tạm thời không phản hồi.'});
      await expect(alert).toBeVisible();
      failureTexts.push({path,reference,text:await alert.innerText()});
    } finally {await page.unroute(match);}
  }
  async function multipart(actor, method, path, fields, expected) {
    const tokenResponse = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const { csrfToken } = await tokenResponse.json();
    const response = await actor.page.request.fetch(path, { method, headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken }, multipart: fields });
    const data = await response.json(); expect(response.status(), `${method} ${data.code || ''}`).toBe(expected); return data;
  }
  async function del(actor, path, data, expected, withCsrf = true) {
    const tokenResponse = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    const { csrfToken } = await tokenResponse.json();
    const response = await actor.page.request.delete(path, { headers: { ...actor.headers, Origin: live.origin, ...(withCsrf ? { 'X-CSRF-Token': csrfToken } : {}) }, data });
    const body = await response.json(); expect(response.status(), `DELETE ${body.code || ''}`).toBe(expected); return body;
  }
  try {
    const assignment = await multipart(tutor, 'POST', base, { operationId: randomUUID(), kind: 'homework', originalName: 'home.txt', submissionDeadlineAt: new Date(Date.now() + 86400000).toISOString(), file: file('Đề bài') }, 201);
    for (const actor of [learner,tutor]) {
      const list = await actor.page.request.get(base,{headers:actor.headers});
      expect(list.status()).toBe(200); expect(list.headers()['cache-control']).toBe('private, no-store');
      expect((await list.json()).items).toEqual(expect.arrayContaining([expect.objectContaining({id:assignment.id,kind:'homework',originalName:'home.txt'})]));
    }
    expect((await guest.request.get(base)).status()).toBe(401);
    expect((await outsiderPage.request.get(base,{headers:outsiderHeaders})).status()).toBe(404);
    expect((await guest.request.get(`${base}/${assignment.id}/download`)).status()).toBe(401);
    const dl = await learner.page.request.get(`${base}/${assignment.id}/download`, { headers: learner.headers });
    expect(dl.status()).toBe(200); expect(await dl.body()).toEqual(file('Đề bài').buffer);
    expect(dl.headers()['content-type']).toContain('application/octet-stream');
    expect(dl.headers()['cache-control']).toBe('private, no-store');
    expect(dl.headers()['content-disposition']).toMatch(/attachment/i);
    expect(dl.headers()['x-content-type-options']).toBe('nosniff');
    const wrongLesson = await learner.page.request.get(`/api/lessons/${lessons[1].id}/materials/${assignment.id}/download`, { headers: learner.headers });
    expect(wrongLesson.status()).toBe(404);
    const outside = await outsiderPage.request.get(`${base}/${assignment.id}/download`, { headers: outsiderHeaders });
    expect(outside.status()).toBe(404);
    const subs = `${base}/${assignment.id}/submissions`;
    const outsideList = await outsiderPage.request.get(subs, { headers: outsiderHeaders });
    expect(outsideList.status()).toBe(404);
    const submission = await multipart(learner, 'POST', subs, { operationId: randomUUID(), originalName: 'work.txt', file: file('Lần một') }, 201);
    for (const actor of [learner, tutor]) {
      const list = await actor.page.request.get(subs, { headers: actor.headers });
      expect(list.status()).toBe(200); expect((await list.json()).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id })]));
      expect(list.headers()['cache-control']).toBe('private, no-store');
      if (actor === learner) {
        const download = await actor.page.request.get(`${subs}/${submission.id}/download`,{headers:actor.headers});
        expect(download.status()).toBe(200); expect(await download.body()).toEqual(file('Lần một').buffer);
        expect(download.headers()['content-type']).toContain('application/octet-stream');
        expect(download.headers()['cache-control']).toBe('private, no-store');
        expect(download.headers()['content-disposition']).toMatch(/attachment/i);
      }
    }
    expect((await guest.request.get(subs)).status()).toBe(401);
    expect((await guest.request.get(`${subs}/${submission.id}/download`)).status()).toBe(401);
    expect((await outsiderPage.request.get(`${subs}/${submission.id}/download`,{headers:outsiderHeaders})).status()).toBe(404);
    expect((await learner.page.request.get(`/api/lessons/${lessons[1].id}/materials/${assignment.id}/submissions`,{headers:learner.headers})).status()).toBe(404);
    expect((await learner.page.request.get(`${base}/${randomUUID()}/submissions/${submission.id}/download`,{headers:learner.headers})).status()).toBe(404);
    const firstPage=await tutor.page.request.get(`${subs}?page=1&limit=1`,{headers:tutor.headers});
    expect(await firstPage.json()).toMatchObject({page:1,limit:1,hasMore:false,items:[{id:submission.id}]});
    const secondPage=await tutor.page.request.get(`${subs}?page=2&limit=1`,{headers:tutor.headers});
    expect(await secondPage.json()).toMatchObject({page:2,limit:1,hasMore:false,items:[]});
    const boundary = await tutor.page.request.get(`${subs}?page=10000&limit=50`, { headers: tutor.headers });
    expect(boundary.status()).toBe(200);
    expect(await boundary.json()).toMatchObject({ page: 10000, limit: 50, hasMore: false, items: [] });
    for (const query of ['page=0', 'page=10001', 'limit=0', 'limit=51', 'page=1.5', 'unknown=1']) {
      const result = await tutor.page.request.get(`${subs}?${query}`, { headers: tutor.headers });
      expect(result.status(), query).toBe(400);
      expect(await result.json()).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.any(String) });
    }
    await learner.page.goto(`/learner/classes/${id}?lesson=${lessons[0].id}`);
    await expect(learner.page.getByText('home.txt',{exact:true})).toBeVisible();
    await expect(learner.page.getByText('work.txt',{exact:false})).toBeVisible();
    const fetched=learner.page.waitForResponse(response=>new URL(response.url()).pathname===`${base}/${assignment.id}/download`);
    await learner.page.getByRole('button',{name:'Tải đề bài',exact:true}).click();
    expect((await fetched).status()).toBe(200);
    await injectFailure(learner.page,`${base}/${assignment.id}/download`,'HOME-095-REQUEST',()=>learner.page.getByRole('button',{name:'Tải đề bài',exact:true}).click());
    const path = `${subs}/${submission.id}`;
    await del(learner, path, { operationId: randomUUID(), expectedRevision: 1 }, 403, false);
    await del(tutor, path, { operationId: randomUUID(), expectedRevision: 1 }, 403);
    await del(learner, path, { operationId: randomUUID(), expectedRevision: 0 }, 400);
    const replacement = await multipart(learner, 'PATCH', path, { operationId: randomUUID(), expectedRevision: '1', originalName: 'work.txt', file: file('Lần hai') }, 200);
    expect(replacement.id).toBe(submission.id);
    const latest = await tutor.page.request.get(`${path}/download`,{headers:tutor.headers});
    expect(latest.status()).toBe(200); expect(await latest.body()).toEqual(file('Lần hai').buffer);
    expect(latest.headers()['cache-control']).toBe('private, no-store'); expect(latest.headers()['content-disposition']).toMatch(/attachment/i);
    await tutor.page.goto(`/tutor/classes/${lessons[0].id}`);
    await expect(tutor.page.getByText('work.txt',{exact:false})).toBeVisible();
    const tutorDownload=tutor.page.waitForResponse(response=>new URL(response.url()).pathname===`${path}/download` && response.status()===200);
    await tutor.page.getByRole('button',{name:'Tải bài làm',exact:true}).click(); await tutorDownload;
    await injectFailure(tutor.page,`${path}/download`,'HOME-097-REQUEST',()=>tutor.page.getByRole('button',{name:'Tải bài làm',exact:true}).click());
    await del(learner, path, { operationId: randomUUID(), expectedRevision: 1 }, 409);
    await del(learner, path, { operationId: randomUUID(), expectedRevision: 2 }, 409);
    const list = await learner.page.request.get(subs, { headers: learner.headers });
    expect(list.status()).toBe(200); expect((await list.json()).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: submission.id })]));
    await injectFailure(learner.page,subs,'HOME-096-REQUEST',async()=>{
      await learner.page.reload();
      await expect(learner.page.getByText('work.txt',{exact:false})).toHaveCount(0);
    });
    await injectFailure(learner.page,base,'HOME-094-REQUEST',async()=>{
      await learner.page.reload();
      await expect(learner.page.getByText('home.txt',{exact:true})).toHaveCount(0);
    });
    console.log('HOME_WEB_FAILURES',JSON.stringify(failureTexts));
    expect(failureTexts.map(item=>({path:item.path,hasRequestId:item.text.includes(item.reference)})))
      .toEqual(failureTexts.map(item=>({path:item.path,hasRequestId:true})));
  } finally { globalThis.fetch = originalFetch; await outsiderContext.close(); await guest.close(); }
});
