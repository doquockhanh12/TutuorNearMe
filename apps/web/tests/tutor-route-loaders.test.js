import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = new URL('../src/features/tutor/TutorApiWorkspace.jsx', import.meta.url);
// This module contains plain JavaScript; resolve its imports without adding a JSX test runtime.
const code = readFileSync(source, 'utf8').replace(/from '([.][^']+)'/g, (_, path) => `from '${new URL(path, source).href}'`);
const { loadTutorDomain } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('timetable without profile data remains usable and retains next week when paginating', async () => {
  const previous=globalThis.fetch, paths=[];
  const window={from:'2026-11-09T00:00:00.000Z',to:'2026-11-16T00:00:00.000Z'};
  globalThis.fetch=async path=>{ paths.push(new URL(path,'http://127.0.0.1')); return new Response(JSON.stringify(path.startsWith('/api/lessons')
    ? {data:[],meta:{page:2,limit:20,hasMore:true}} : {availability_revision:'3',slots:[]}),{status:200,headers:{'Content-Type':'application/json'}}); };
  try {
    const state=await loadTutorDomain({id:'actor',tutorId:'own-tutor'},{path:'/tutor/timetable',queries:{lessons:{...window,page:2}}});
    assert.equal(state.tutorId,'own-tutor');assert.deepEqual(state.settings,{});assert.equal(state.availabilityMeta.from,window.from);
    assert.equal(state.availabilityMeta.to,window.to);assert.equal(state.listMeta.lessons.page,2);assert.equal(paths.length,2);
    for(const url of paths) assert.equal(url.searchParams.get('from'),window.from);
    assert.ok(paths.some(url=>url.pathname==='/api/lessons'&&url.searchParams.get('page')==='2'));
    assert.ok(paths.every(url=>!url.pathname.endsWith('/profile')&&!url.pathname.includes('/conversations')));
  } finally { globalThis.fetch=previous; }
});
