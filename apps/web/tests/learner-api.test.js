import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapTutor, mapSlot, mapLesson, mapRequest, classPayload, displayMoneyNumber, createLearnerActions, loadLearnerDomain } from '../src/api/learner.js';

describe('Learner API adapters', () => {
  it('uses offering-owned fees, duration, discipline and levels rather than tutor profile price', () => {
    const tutor = mapTutor({ id:'t', price:1, session_minutes:45, users_tutor_profiles_user_idTousers:{display_name:'Gia Sư Test'}, tutor_offerings:[{id:'math',discipline_id:'d',session_minutes:60,disciplines:{name:'Toán'},class_listing_prices:{fee_per_session_minor:'150000'},tutor_offering_formats:[{format:'online'}],tutor_offering_education_levels:[{education_levels:{name:'Lớp 8'}}]}] });
    assert.equal(tutor.price,150000); assert.equal(tutor.offerings[0].sessionMinutes,60); assert.deepEqual(tutor.subjects,['Toán']); assert.deepEqual(tutor.levels,['Lớp 8']); assert.equal(tutor.image,null); assert.equal(tutor.rating,undefined);
  });
  it('keeps the full shared availability slot id and boundaries', () => {
    const slot=mapSlot({id:'slot',starts_at:'2026-11-01T11:00:00Z',ends_at:'2026-11-01T13:00:00Z'});
    assert.equal(slot.id,'slot'); assert.equal(slot.end-slot.start,120); assert.equal(slot.startsAt,'2026-11-01T11:00:00.000Z');
  });
  it('preserves elapsed duration for a slot crossing midnight', () => {
    const slot=mapSlot({id:'night',starts_at:'2026-11-01T23:30:00+07:00',ends_at:'2026-11-02T01:00:00+07:00'});
    assert.equal(slot.end-slot.start,90);
  });
  it('keeps immutable lesson fee and exposes no private tutor notes', () => {
    const lesson=mapLesson({id:'l',starts_at:'2026-11-01T11:00:00Z',ends_at:'2026-11-01T12:00:00Z',fee_per_session_minor:'150000',status:'scheduled',tutor_notes:'private'});
    assert.equal(lesson.status,'confirmed'); assert.equal(lesson.sessionFee,150000); assert.equal(lesson.notes,undefined);
  });
  it('preserves decimal strings that cannot be safely represented as JS numbers', () => {
    assert.equal(displayMoneyNumber('9007199254740993'),null); assert.equal(displayMoneyNumber('30000000'),30000000);
    assert.equal(mapRequest({fee_per_session_minor:'9007199254740993'}).feePerSessionMinor,'9007199254740993');
  });
  it('class creation resolves catalog IDs and sends weekly schedule only, even when a preview contains dated proposals', () => {
    const state={subjects:[{id:'d',name:'Toán'}],educationLevels:[{id:'e',name:'Lớp 8',is_selectable:true}]};
    const input={operationId:'operation',subject:'Toán',grade:'Lớp 8',format:'online',budgetAmount:150000,learningGoal:'Ôn tập',sessionMinutes:45,schedule:{timezone:'Asia/Ho_Chi_Minh',slots:[{weekday:1,startsAt:'18:30'}]},proposals:[{date:'2026-11-01',start:1110,end:1155}]};
    const payload=classPayload(input,state); assert.equal(payload.feePerSessionMinor,'150000'); assert.deepEqual(payload.educationLevelIds,['e']); assert.equal(payload.sessionMinutes,45); assert.deepEqual(payload.schedule,input.schedule); assert.equal(Object.hasOwn(payload,'slots'),false);
    assert.throws(()=>classPayload({...input,schedule:undefined},state),/ít nhất/); assert.throws(()=>classPayload({...input,subject:'Invented'},state),/danh mục/);
    assert.throws(()=>classPayload({...input,format:'offline'},state),/địa chỉ/);
  });
  it('initial learner load does not fan out per-class applications or duplicate shared wallet reads', async () => {
    const originalFetch=globalThis.fetch, paths=[];
    globalThis.fetch=async path => {
      paths.push(path);
      const route=path.split('?')[0];
      const data=route==='/api/catalog/disciplines' || route==='/api/catalog/education-levels' ? []
        : route==='/api/learners/me/profile' ? {id:'u',display_name:'Test'}
        : {data:route==='/api/classes' ? Array.from({length:15},(_,i)=>({id:`class-${i}`,feePerSessionMinor:'150000'})) : [],meta:{hasMore:false}};
      return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
    };
    try {
      const state=await loadLearnerDomain({id:'u',role:'learner'},{path:'/learner/my-classes'});
      assert.equal(state.classPosts.length,15); assert.deepEqual(state.proposals,[]);
      assert.equal(Object.hasOwn(state,'wallets'),false);
      assert.equal(paths.some(path=>path.includes('/applications') || path.includes('/wallet')),false);
      assert.deepEqual(paths.map(path => path.split('?')[0]), ['/api/classes', '/api/requests']);
    } finally { globalThis.fetch=originalFetch; }
  });
  it('loads search catalogs without requesting tutors until a submitted query is provided', async () => {
    const originalFetch = globalThis.fetch, calls = [];
    globalThis.fetch = async path => {
      const url = new URL(path, 'http://localhost');
      calls.push(url);
      const data = url.pathname.startsWith('/api/catalog/') ? []
        : { data: [{ id: 'tutor-1', tutor_offerings: [] }], meta: { page: 1, limit: 20, hasMore: false } };
      return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    try {
      const user = { id: 'learner-1', role: 'learner' };
      const initial = await loadLearnerDomain(user, { path: '/learner/search' });
      assert.deepEqual(initial.subjects, []);
      assert.deepEqual(initial.educationLevels, []);
      assert.deepEqual(initial.profiles, []);
      assert.deepEqual(calls.map(url => url.pathname).sort(), ['/api/catalog/disciplines', '/api/catalog/education-levels']);

      const beforeSubmit = calls.length;
      const draft = { q: 'Toán', format: 'online', page: 1, limit: 20 };
      assert.equal(calls.length, beforeSubmit, 'editing draft filters does not request the tutor list');
      const submitted = await loadLearnerDomain(user, { path: '/learner/search', queries: { tutors: draft } });
      const tutorCalls = calls.filter(url => url.pathname === '/api/tutors');
      assert.equal(tutorCalls.length, 1, 'submit requests one server page');
      assert.equal(tutorCalls[0].searchParams.get('q'), 'Toán');
      assert.equal(tutorCalls[0].searchParams.get('format'), 'online');
      assert.equal(tutorCalls[0].searchParams.get('page'), '1');
      assert.equal(submitted.profiles[0].id, 'tutor-1');
    } finally { globalThis.fetch = originalFetch; }
  });
  it('surfaces tutor search API errors without a success state or demo profiles', async () => {
    const originalFetch = globalThis.fetch, calls = [];
    globalThis.fetch = async (path, options = {}) => {
      const url = new URL(path, 'http://localhost');
      calls.push({ url, method: options.method || 'GET' });
      const isTutorSearch = url.pathname === '/api/tutors';
      const body = isTutorSearch ? { message: 'Search unavailable' } : [];
      return new Response(JSON.stringify(body), {
        status: isTutorSearch ? 503 : 200,
        headers: { 'Content-Type': 'application/json', ...(isTutorSearch ? { 'X-Request-Id': 'search-503' } : {}) },
      });
    };
    try {
      const state = await loadLearnerDomain({ id: 'learner-1', role: 'learner' }, { path: '/learner/search', queries: { tutors: { q: 'Toán', limit: 20, page: 1 } } });
      const searches = calls.filter(({ url }) => url.pathname === '/api/tutors');
      assert.equal(searches.length, 1);
      assert.equal(searches[0].method, 'GET');
      assert.equal(searches[0].url.searchParams.get('q'), 'Toán');
      assert.deepEqual(state.profiles, [], 'a failed server search must not show demo or stale tutor profiles');
      assert.equal(state.listMeta.profiles, undefined, 'a failed request must not look like a successful result page');
      assert.deepEqual(state.tutorSearchError, { requestId: 'search-503' });
    } finally { globalThis.fetch = originalFetch; }
  });
  it('lazy application mutations refuse a class outside the current account state', async () => {
    const actions=createLearnerActions({user:{id:'u'},getState:()=>({classPosts:[{id:'foreign',learnerId:'other'}],proposals:[]}),refresh:async()=>{}});
    assert.equal((await actions.selectProposal('application','foreign')).ok,false);
    assert.equal((await actions.rejectProposal('application','missing')).ok,false);
  });
  it('does not invent a slot id or send a request without a real offering', async () => {
    const actions=createLearnerActions({user:{id:'u'},getState:()=>({profiles:[]}),refresh:async()=>{}});
    const result=await actions.createRequest({tutorId:'t',offeringId:null,proposals:[]}); assert.equal(result.ok,false); assert.match(result.error,/công bố/);
  });
});
