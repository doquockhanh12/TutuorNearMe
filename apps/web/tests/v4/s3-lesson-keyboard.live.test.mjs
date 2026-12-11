import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, create, db, deposit, expectBound, launchedOfferings, learner, pathFor, post, total, tutor } from './s2-learner-direct-fixture.mjs';

test('LES-25 desktop lesson keyboard, named controls, retry, theme and modal focus', { timeout: 150_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra thao tác bàn phím trong lớp.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const lesson = lessons[0], base = `/api/lessons/${lesson.id}/materials`, bucket = 'lesson-materials-private';
  const originalFetch = globalThis.fetch, objects = new Map();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound storage request');
    if (url.pathname === `/storage/v1/bucket/${bucket}`) return Response.json({ id: bucket, public: false });
    const prefix = `/storage/v1/object/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return originalFetch(input, options);
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (options.method === 'POST') {
      const bytes = Buffer.from(options.body);
      await db.query('INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4)', [bucket, key, JSON.stringify({size:bytes.length}), randomUUID()]);
      objects.set(key, bytes); return new Response(null, {status:200});
    }
    if (!options.method || options.method === 'GET') return objects.has(key) ? new Response(objects.get(key)) : new Response(null,{status:404});
    throw new Error('Unexpected storage operation');
  };
  async function reachByTab(page, target, label) {
    await page.evaluate(() => { document.activeElement?.blur(); });
    for (let i = 0; i < 180; i++) {
      await page.keyboard.press('Tab');
      if (await target.evaluate(element => element === document.activeElement)) {
        const focus = await target.evaluate(element => {
          const css = getComputedStyle(element);
          return { visible: element.matches(':focus-visible'), outline: `${css.outlineStyle} ${css.outlineWidth}`,
            shadow: css.boxShadow, border: css.borderColor };
        });
        expect(focus.visible, `${label}: focus-visible`).toBe(true);
        const focusedStyle = JSON.stringify(focus);
        await target.evaluate(element => element.blur());
        const idle = await target.evaluate(element => {
          const css = getComputedStyle(element);
          return { outline: `${css.outlineStyle} ${css.outlineWidth}`, shadow: css.boxShadow, border: css.borderColor };
        });
        expect(focusedStyle, `${label}: focus indicator`).not.toBe(JSON.stringify({ visible: true, ...idle }));
        await target.focus();
        return;
      }
    }
    throw new Error(`${label}: not reached with Tab`);
  }
  async function inspectText(locator, label) {
    const result = await locator.evaluate(element => {
      const parse = value => (value.match(/[\d.]+/g) || []).map(Number);
      const blend = (front, back) => { const alpha = front[3] ?? 1; return front.slice(0,3).map((v,i) => v*alpha+back[i]*(1-alpha)); };
      let background = [255,255,255], layers = [];
      for (let node=element; node; node=node.parentElement) {
        const value=parse(getComputedStyle(node).backgroundColor);
        if (value.length>=3) layers.push(value);
      }
      for (const layer of layers.reverse()) background=blend(layer,background);
      const foreground=blend(parse(getComputedStyle(element).color),background);
      const luminance = rgb => rgb.map(x=>x/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4)
        .reduce((sum,x,i)=>sum+x*[0.2126,0.7152,0.0722][i],0);
      const values=[luminance(foreground),luminance(background)].sort((a,b)=>b-a);
      const range=document.createRange(); range.selectNodeContents(element);
      const text=range.getBoundingClientRect(), box=element.getBoundingClientRect();
      return { ratio:(values[0]+0.05)/(values[1]+0.05), textWidth:text.width, boxWidth:box.width,
        scrollWidth:element.scrollWidth, clientWidth:element.clientWidth };
    });
    console.log('LES25_TEXT',JSON.stringify({label,...result}));
    expect(result.ratio,`${label}: contrast`).toBeGreaterThanOrEqual(4.5);
    expect(result.scrollWidth,`${label}: clipped content`).toBeLessThanOrEqual(result.clientWidth+1);
    expect(result.textWidth,`${label}: text overflows control`).toBeLessThanOrEqual(result.boxWidth+1);
  }
  try {
    const tp=tutor.page, lp=learner.page;
    await tp.goto(`/tutor/classes/${lesson.id}`);
    const tabs=tp.getByRole('tab', {name:/^Buổi [1-4]$/});
    await expect(tabs).toHaveCount(4);
    await reachByTab(tp,tabs.first(),'tutor first lesson');
    for (let i=0;i<4;i++) {
      const tab=tabs.nth(i); await reachByTab(tp,tab,`tutor lesson ${i+1}`); await expect(tab).toBeFocused();
      await tp.keyboard.press('Enter'); await expect(tab).toHaveAttribute('aria-selected','true');
    }
    await tabs.first().focus(); await tp.keyboard.press('Enter');
    const create=tp.getByRole('button',{name:'Tạo bài tập mới'});
    await reachByTab(tp,create,'create assignment'); await tp.keyboard.press('Enter');
    await expect(tp.getByLabel('Chọn tệp đề bài')).toBeVisible();
    await expect(tp.getByRole('button',{name:'Giao bài tập',exact:true})).toBeVisible();
    await reachByTab(tp,tp.getByLabel('Chọn tệp đề bài'),'tutor upload');
    await tp.getByLabel('Chọn tệp đề bài').setInputFiles({name:'De-bai.txt',mimeType:'text/plain',buffer:Buffer.from('bài tập')});
    await tp.getByLabel('Hạn nộp lần đầu (giờ Việt Nam)').fill(new Date(Date.now()+31*3600_000).toISOString().slice(0,16));
    const save=tp.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname===base);
    await reachByTab(tp,tp.getByRole('button',{name:'Giao bài tập',exact:true}),'tutor send'); await tp.keyboard.press('Enter');
    expect((await save).status()).toBe(201);
    await expect(tp.getByRole('button',{name:'Tải đề bài',exact:true})).toBeVisible();
    await lp.goto(`/learner/classes/${id}?lesson=${lesson.id}`);
    for(let i=1;i<=4;i++) {
      const button=lp.getByRole('button',{name:`Buổi ${i}`,exact:true});
      await reachByTab(lp,button,`learner lesson ${i}`); await expect(button).toBeFocused(); await lp.keyboard.press('Enter');
      await expect(lp.getByText(`Đang xem: Buổi ${i} / 4`)).toBeVisible();
    }
    await lp.getByRole('button',{name:'Buổi 1',exact:true}).focus(); await lp.keyboard.press('Enter');
    await expect(lp.getByLabel('Chọn tệp nộp lần đầu')).toBeVisible();
    await expect(lp.getByRole('button',{name:'Nộp bài',exact:true})).toBeVisible();
    await expect(lp.getByRole('button',{name:'Tải đề bài',exact:true})).toBeVisible();
    await reachByTab(lp,lp.getByRole('button',{name:'Buổi 1',exact:true}),'learner first lesson');
    await reachByTab(lp,lp.getByLabel('Chọn tệp nộp lần đầu'),'learner upload');
    await reachByTab(lp,lp.getByRole('button',{name:'Tải đề bài',exact:true}),'learner download');
    await lp.getByLabel('Chọn tệp nộp lần đầu').setInputFiles({name:'Bai-lam.txt',mimeType:'text/plain',buffer:Buffer.from('bài làm')});
    await reachByTab(lp,lp.getByRole('button',{name:'Nộp bài',exact:true}),'learner send');
    const match=url=>url.pathname===base, requestId='LES25-READ-RETRY';
    await lp.route(match,route=>route.fulfill({status:503,json:{code:'UNAVAILABLE',message:'Tạm thời không tải được bài tập.',requestId}}));
    await lp.reload(); const panel=lp.locator('.session-block--homework');
    await expect(panel.getByRole('alert')).toContainText(requestId);
    await lp.unroute(match); const retry=panel.getByRole('button',{name:'Tải lại',exact:true});
    await retry.focus(); await lp.keyboard.press('Enter'); await expect(lp.getByRole('button',{name:'Tải đề bài',exact:true})).toBeVisible();
    for (const [width,dark] of [[1440,false],[1024,true]]) {
      await lp.setViewportSize({width,height:900});
      if(dark) await lp.getByRole('switch',{name:'Chuyển sang chế độ ban đêm'}).click();
      await expect(lp.locator('html')).toHaveAttribute('data-theme',dark?'dark':'light');
      await lp.evaluate(()=>{document.documentElement.style.zoom='1.25';});
      const target=lp.getByRole('button',{name:'Buổi 1',exact:true});
      await target.focus(); await expect(target).toBeFocused();
      await inspectText(target,`${width} ${dark?'dark':'light'} lesson button`);
      const view=await lp.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
        focus:document.activeElement?.getBoundingClientRect().width}));
      console.log('LES25_REFLOW',JSON.stringify({width,theme:dark?'dark':'light',zoom:1.25,...view}));
      expect(view.focus).toBeGreaterThan(0); expect(view.scroll).toBeLessThanOrEqual(view.width+1);
    }
    await lp.evaluate(()=>{document.documentElement.style.zoom='';});
    await lp.clock.setFixedTime(lesson.starts_at); await lp.goto('/learner/schedule');
    const event=lp.locator('.weekly-timeline').getByRole('button',{name:new RegExp(lesson.starts_at.toISOString().slice(0,10))});
    await expect(event).toHaveCount(1); await event.focus(); await lp.keyboard.press('Enter');
    const dialog=lp.getByRole('dialog'); await expect(dialog).toBeVisible();
    await lp.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(event).toBeFocused();
  } finally { globalThis.fetch=originalFetch; }
});
