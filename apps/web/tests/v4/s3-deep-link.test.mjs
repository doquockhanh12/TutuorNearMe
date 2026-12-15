import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const requestId='74000000-0000-4000-8000-000000000002';
const tutorId='10000000-0000-4000-8000-000000000010';
const learnerId='10000000-0000-4000-8000-000000000001';
const lessonIds=[1,2,3].map(n=>`74000000-0000-4000-8000-00000000010${n}`);
const lessons=lessonIds.map((id,i)=>({id,request_id:requestId,tutor_id:tutorId,learner_id:learnerId,status:'scheduled',format:'online',fee_per_session_minor:'180000',learning_title_snapshot:`Toán gần nhau ${i+1}`,
  starts_at:new Date(Date.UTC(2026,11,7+i,10)).toISOString(),ends_at:new Date(Date.UTC(2026,11,7+i,10,45)).toISOString()}));

test('LES-03 Tutor timetable deep link and switching retain lesson-scoped data', {timeout:45000}, async()=>{
  const browser=await browserFixture();
  const {context,page}=await scenario(browser,{role:'tutor'},{width:1440});
  const reads=[];
  const later = { ...lessons[2], id: '74000000-0000-4000-8000-000000000104', learning_title_snapshot: 'Buổi ôn tập trang sau',
    starts_at: '2026-12-11T10:00:00.000Z', ends_at: '2026-12-11T10:45:00.000Z' };
  const allLessons = [...lessons, later];
  try {
    await page.clock.setFixedTime(new Date('2026-12-08T10:00:00Z'));
    await page.route('**/api/lessons?*',route=>{
      const url=new URL(route.request().url());
      const relationshipId = url.searchParams.get('relationshipId');
      const pageNumber = Number(url.searchParams.get('page') ?? 1);
      reads.push({ path: url.pathname, relationshipId, page: pageNumber });
      const nextPage = relationshipId === requestId && pageNumber === 2;
      return route.fulfill({json:{data:nextPage ? [later] : lessons,
        meta:{page:pageNumber,limit:3,hasMore:relationshipId === requestId && !nextPage}}});
    });
    await page.route(/\/api\/lessons\/[^/?]+(?:\/[^?]*)?(?:\?.*)?$/,async route=>{
      const url=new URL(route.request().url()), parts=url.pathname.split('/');
      const id=parts[3], index=allLessons.findIndex(row => row.id === id);
      if(index<0) return route.fallback();
      reads.push({path:url.pathname,lessonId:id});
      if(parts[4]==='notes') return route.fulfill({json:{lessonId:id,privateNote:`Ghi chú riêng ${index+1}`,revision:String(index+1)}});
      if(parts[4]==='materials' && parts.length===5) {
        if(index===1) await new Promise(resolve=>setTimeout(resolve,150));
        return route.fulfill({json:{items:[{id,kind:'homework',originalName:`Bài tập riêng ${index+1}.pdf`,submissionDeadlineAt:'2027-01-01T00:00:00Z'}]}});
      }
      if(parts[4]==='materials') return route.fulfill({json:{items:[],page:1,limit:20,hasNext:false}});
      if(parts[4]==='completion') return route.fulfill({json:{lessonId:id,status:'scheduled',evidence:[],completionWindow:null,teachingOutcome:{outcome:'completed',assessment:`Nhận xét hoàn thành ${index+1}`,rating:index+6},attendance:null}});
      if(parts.length===4) return route.fulfill({json:allLessons[index]});
      return route.fallback();
    });
    await page.goto('/tutor/timetable');
    const event=page.locator('.weekly-timeline').getByRole('button',{name:/Toán gần nhau 2.*2026-12-08/});
    await expect(event).toHaveCount(1);
    await event.click();
    const dialog=page.getByRole('dialog');
    const link=dialog.getByRole('link',{name:/Mở chi tiết lớp học/});
    await expect(link).toHaveAttribute('href',new RegExp(lessonIds[1]+'$'));
    await link.click();
    await expect(page).toHaveURL(new RegExp('/tutor/classes/'+lessonIds[1]+'$'));
    async function verify(index) {
      const tab=page.getByRole('tab',{name:`Buổi ${index+1}`,exact:true});
      await expect(tab).toHaveAttribute('aria-selected','true');
      await expect(page.getByPlaceholder('Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau...')).toHaveValue(`Ghi chú riêng ${index+1}`);
      await expect(page.getByText(`Bài tập riêng ${index+1}.pdf`,{exact:true})).toBeVisible();
      await expect(page.getByText(`Nhận xét hoàn thành ${index+1}`,{exact:false})).toBeVisible();
      for(const other of [1,2].filter(n=>n!==index)) await expect(page.getByText(`Bài tập riêng ${other+1}.pdf`,{exact:true})).toHaveCount(0);
    }
    await verify(1);
    await page.getByRole('tab',{name:'Buổi 3',exact:true}).click();
    await verify(2);
    await page.getByRole('tab',{name:'Buổi 2',exact:true}).click();
    await verify(1);
    await page.reload();
    await verify(1);
    const pages=page.getByRole('navigation',{name:'Danh sách buổi học'});
    await pages.getByRole('button',{name:'Trang sau'}).click();
    await expect(pages).toContainText('Trang 2');
    await expect(page.getByPlaceholder('Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau...')).toHaveValue('Ghi chú riêng 4');
    await expect(page.getByText('Bài tập riêng 4.pdf',{exact:true})).toBeVisible();
    await expect(page.getByText('Nhận xét hoàn thành 4',{exact:false})).toBeVisible();
    await expect(page.getByText('Bài tập riêng 2.pdf',{exact:true})).toHaveCount(0);
    assert.ok(reads.some(x=>x.relationshipId===requestId && x.page===2));
    assert.ok(reads.some(x=>x.relationshipId===lessonIds[1]));
    for(const id of [...lessonIds.slice(1),later.id]) for(const suffix of ['notes','materials','completion']) assert.ok(reads.some(x=>x.path===`/api/lessons/${id}/${suffix}`));
  } finally {await context.close();await browser.close();}
});

test('LES-03 Learner timetable opens lesson two and preserves homework/completion across switching and reload', {timeout:45000}, async()=>{
  const browser=await browserFixture();
  const {context,page}=await scenario(browser,{role:'learner'},{width:1440});
  const classId='74000000-0000-4000-8000-000000000001';
  const reads=[];
  try {
    await page.clock.setFixedTime(new Date('2026-12-08T10:00:00Z'));
    await page.route(`**/api/classes/${classId}`,route=>route.fulfill({json:{id:classId,request_id:requestId,learner_id:learnerId,status:'matched',moderation_status:'approved',title:'Lớp gần nhau tổng hợp',format:'online',feePerSessionMinor:'180000',disciplines:{name:'Toán gần nhau'}}}));
    await page.route(`**/api/classes/${requestId}`,route=>route.fulfill({status:404,json:{code:'NOT_FOUND'}}));
    await page.route(`**/api/requests/${requestId}`,route=>route.fulfill({json:{id:requestId,learner_id:learnerId,tutor_id:tutorId,status:'accepted',fee_per_session_minor:'180000',disciplines:{name:'Toán gần nhau'}}}));
    await page.route('**/api/lessons?*',route=>{
      const url=new URL(route.request().url()); reads.push({path:url.pathname,query:url.search});
      const requestScoped = url.searchParams.get('requestId') === requestId;
      const pageNumber = Number(url.searchParams.get('page') ?? 1);
      const data = !requestScoped ? lessons : pageNumber === 1 ? lessons.slice(0, 2) : lessons.slice(2);
      return route.fulfill({json:{data,meta:{page:pageNumber,limit:2,hasMore:requestScoped && pageNumber===1}}});
    });
    await page.route(/\/api\/lessons\/[^/?]+(?:\/[^?]*)?(?:\?.*)?$/,async route=>{
      const parts=new URL(route.request().url()).pathname.split('/'), id=parts[3], index=lessonIds.indexOf(id);
      if(index<0) return route.fallback();
      reads.push({path:parts.join('/'),lessonId:id});
      if(parts[4]==='materials' && parts.length===5) {
        if(index===1) await new Promise(resolve=>setTimeout(resolve,150));
        return route.fulfill({json:{items:[{id,kind:'homework',originalName:`Bài tập riêng ${index+1}.pdf`,submissionDeadlineAt:'2027-01-01T00:00:00Z'}]}});
      }
      if(parts[4]==='materials') return route.fulfill({json:{items:[],page:1,limit:20,hasNext:false,submissionState:{canSubmit:false}}});
      if(parts[4]==='completion') return route.fulfill({json:{lessonId:id,status:'scheduled',evidence:[],completionWindow:null,teachingOutcome:{outcome:'completed',assessment:`Nhận xét hoàn thành ${index+1}`,rating:index+6},attendance:null}});
      if(parts[4]==='no-show') return route.fulfill({json:{lessonId:id,decisions:[],appeals:[]}});
      if(parts.length===4) return route.fulfill({json:lessons[index]});
      return route.fallback();
    });
    await page.goto('/learner/schedule');
    const event=page.locator('.weekly-timeline').getByRole('button',{name:/Toán gần nhau 2.*2026-12-08/});
    await expect(event).toHaveCount(1);
    await event.focus(); await expect(event).toBeFocused(); await page.keyboard.press('Enter');
    const dialog=page.getByRole('dialog');
    const link=dialog.getByRole('link',{name:/Mở chi tiết lớp học/});
    const matchesRequest = url => url.origin === new URL(page.url()).origin &&
      url.pathname === '/learner/classes/' + requestId &&
      url.searchParams.getAll('lesson').join(',') === lessonIds[1] &&
      url.searchParams.getAll('source').join(',') === 'request';
    await expect.poll(async () => matchesRequest(new URL(await link.getAttribute('href'), page.url()))).toBe(true);
    await link.click();
    await expect(page).toHaveURL(matchesRequest);
    async function verify(index) {
      await expect(page.locator('.session-scrubber-current-label')).toContainText(`Buổi ${index+1} / 3`);
      await expect(page.locator('.session-block--homework').getByText(`Bài tập riêng ${index+1}.pdf`,{exact:true})).toBeVisible();
      await expect(page.getByText(`Nhận xét hoàn thành ${index+1}`,{exact:false})).toBeVisible();
      for(const other of [1,2].filter(n=>n!==index)) await expect(page.getByText(`Bài tập riêng ${other+1}.pdf`,{exact:true})).toHaveCount(0);
    }
    await verify(1);
    await page.getByRole('button',{name:'Buổi 3',exact:true}).click(); await verify(2);
    await page.getByRole('button',{name:'Buổi 2',exact:true}).click(); await verify(1);
    await page.reload(); await verify(1);
    assert.ok(reads.some(x=>x.query?.includes('requestId='+requestId)));
    assert.ok(reads.some(x=>x.query?.includes('requestId='+requestId) && new URLSearchParams(x.query).get('page')==='2'));
    for(const id of lessonIds.slice(1)) for(const suffix of ['materials','completion']) assert.ok(reads.some(x=>x.path===`/api/lessons/${id}/${suffix}`));
  } finally {await context.close();await browser.close();}
});
