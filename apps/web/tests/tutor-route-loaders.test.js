import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setSessionCsrf, clearApiSession } from '../src/api/client.js';
const source = new URL('../src/features/tutor/TutorApiWorkspace.jsx', import.meta.url);
// This module contains plain JavaScript; resolve its imports without adding a JSX test runtime.
const code = readFileSync(source, 'utf8').replace(/from '([.][^']+)'/g, (_, path) => `from '${new URL(path, source).href}'`);
const { loadTutorDomain, createTutorActions } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('timetable without profile data remains usable and retains next week when paginating', async () => {
  const previous=globalThis.fetch, paths=[];
  const window={from:'2026-11-09T00:00:00.000Z',to:'2026-11-16T00:00:00.000Z'};
  globalThis.fetch=async path=>{ paths.push(new URL(path,'http://127.0.0.1')); return new Response(JSON.stringify(path.startsWith('/api/lessons')
    ? {data:[],meta:{page:2,limit:20,hasMore:true}} : {availability_revision:'3',slots:[]}),{status:200,headers:{'Content-Type':'application/json'}}); };
  try {
    const state=await loadTutorDomain({id:'actor',tutorId:'own-tutor'},{path:'/tutor/timetable',queries:{lessons:{...window,page:2}}});
    assert.equal(state.tutorId,'own-tutor');assert.deepEqual(state.settings,{});assert.equal(state.availabilityMeta.from,window.from);
    assert.equal(state.availabilityMeta.to,window.to);assert.equal(state.listMeta.lessons.page,2);assert.equal(paths.length,1);
    for(const url of paths) assert.equal(url.searchParams.get('from'),window.from);
    assert.ok(paths.some(url=>url.pathname==='/api/lessons'&&url.searchParams.get('page')==='2'));
    assert.ok(paths.every(url=>!url.pathname.endsWith('/profile')&&!url.pathname.includes('/conversations')));
  } finally { globalThis.fetch=previous; }
});


test('tutor marketplace loads catalogs without classes until an explicit query is submitted', async () => {
  const previous = globalThis.fetch, paths = [];
  globalThis.fetch = async path => {
    paths.push(new URL(path, 'http://localhost'));
    return new Response(JSON.stringify(path.startsWith('/api/catalog/') ? [] : { data: [], meta: { page: 1, limit: 20, hasMore: false } }), { status: 200 });
  };
  try {
    await loadTutorDomain({ id: 'actor', tutorId: 'tutor' }, { path: '/tutor/find-students' });
    assert.equal(paths.some(url => url.pathname === '/api/classes'), false);
    await loadTutorDomain({ id: 'actor', tutorId: 'tutor' }, { path: '/tutor/find-students', queries: { classes: { q: 'Toán', page: 2, limit: 20 } } });
    const classes = paths.filter(url => url.pathname === '/api/classes');
    assert.equal(classes.length, 1);
    assert.equal(classes[0].searchParams.get('q'), 'Toán');
    assert.equal(classes[0].searchParams.get('page'), '2');
    assert.equal(paths.some(url => url.pathname.includes('availability')), false);
  } finally { globalThis.fetch = previous; }
});

test('tutor create route loads actual catalogs and the signed-in Tutor profile', async () => {
  const previous = globalThis.fetch, paths = [];
  const profile = {
    id: 'tutor', tutorLegalName: 'Gia sư tổng hợp',
    tutor_subjects: [], tutor_levels: [], tutor_formats: [],
    occupation: { kind: 'other', occupationName: 'Soạn giáo trình', workplaceName: 'Cơ sở tổng hợp' },
  };
  globalThis.fetch = async path => {
    paths.push(path);
    return Response.json(path === '/api/tutors/me/profile' ? profile : []);
  };
  try {
    const state = await loadTutorDomain({ id: 'actor', tutorId: 'tutor' }, { path: '/tutor/post-class' });
    assert.deepEqual(paths.sort(), [
      '/api/catalog/disciplines', '/api/catalog/education-levels', '/api/catalog/skill-levels', '/api/tutors/me/profile',
    ]);
    assert.deepEqual(state.tutorProfileRaw, profile);
    assert.equal(state.tutorProfileLoadError, null);
  } finally { globalThis.fetch = previous; }
});

test('tutor acceptance retries preserve operation ID and return queued receipt without claiming a match', async () => {
  const previous = globalThis.fetch, bodies = [];
  const receipt = { requestId: 'request', batchId: 'batch', status: 'queued' };
  setSessionCsrf('test');
  globalThis.fetch = async (_path, options) => {
    bodies.push(JSON.parse(options.body));
    return new Response(JSON.stringify(bodies.length === 1 ? { message: 'Retry' } : receipt), { status: bodies.length === 1 ? 503 : 200 });
  };
  try {
    const actions = createTutorActions({ user: { id: 'actor' }, getState: () => ({ requests: [{ id: 'request', funding: { fundingStatus: 'reserved' } }] }), refresh: async () => {} });
    assert.equal(typeof await actions.decide('request', 'accepted'), 'string');
    assert.deepEqual(await actions.decide('request', 'accepted'), receipt);
    assert.equal(bodies[0].operationId, bodies[1].operationId);
    assert.match(bodies[0].operationId, /^[a-f0-9-]{36}$/);
  } finally { globalThis.fetch = previous; clearApiSession(); }
});
