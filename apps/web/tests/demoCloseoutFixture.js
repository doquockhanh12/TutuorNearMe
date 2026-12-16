import assert from 'node:assert/strict';
import { holdEscrowDeposit, disburseEscrowLesson, confirmSessionCompletion } from '../src/features/domain/demoDomain.js';
import { saveLearningRecord } from '../src/features/domain/learning.js';

// A synthetic four-week class is completed through the same Demo actions as
// the UI. The clock belongs only to this synchronous test process.
export function makeDemoSettledClass(initial, amount, tag) {
  const RealDate = Date;
  let clock = RealDate.parse('2026-10-01T00:00:00+07:00');
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  };
  try {
    const learner = initial.users.find(user => user.id === 'demo-learner');
    const tutor = initial.users.find(user => user.id === 'demo-tutor');
    const profile = initial.profiles.find(item => item.accountId === tutor.id);
    const ids = [1,2,3,4].map(index => tag + '-lesson-' + index);
    const dates = ['2026-10-05','2026-10-12','2026-10-19','2026-10-26'];
    const fee = amount / 4;
    assert.ok(Number.isSafeInteger(fee));
    let state = { ...initial, lessons: [...initial.lessons, ...dates.map((date,index) => ({
      id:ids[index], courseId:tag, classPostId:tag+'-post', learnerId:learner.id, tutorId:profile.id,
      subject:'Toán kiểm thử', learner:learner.fullName, sessionFee:fee, sessionIndex:index+1, totalSessions:4, date, start:1080, end:1140,
      status:'confirmed', materials:[] }))],
      fourWeekCourses:[...initial.fourWeekCourses, {id:tag,totalSessions:4}] };
    const held = holdEscrowDeposit(state,{learnerId:learner.id,tutorId:tutor.id,amount,
      classPostId:tag+'-post',lessonIds:ids,sessionCount:4,feePerSession:fee});
    assert.ok(held.state,held.error);
    state=held.state;
    const heldState=state;
    for(let index=0;index<ids.length;index++) {
      clock=RealDate.parse(dates[index]+'T17:00:00+07:00');
      const material=saveLearningRecord(state,tutor,ids[index],{materials:[{name:'lesson.txt',type:'text/plain',
        dataUrl:'data:text/plain;base64,TGVzc29uIG1hdGVyaWFs',kind:'main'}]});
      assert.ok(material.ok,material.error);state=material.state;
      clock=RealDate.parse(dates[index]+'T19:01:00+07:00');
      const confirmed=confirmSessionCompletion(state,learner,ids[index],{},new Date());
      assert.ok(confirmed.ok,confirmed.error);state=confirmed.state;
    }
    clock=RealDate.parse('2026-10-27T19:00:00+07:00');
    state=disburseEscrowLesson(state,held.escrowId);
    assert.equal(state.escrowTransactions.find(item=>item.id===held.escrowId).status,'held');
    const closedState=state;
    clock+=24*3600000;
    state=disburseEscrowLesson(state,held.escrowId);
    return { heldState, closedState, settledState:state, escrowId:held.escrowId };
  } finally { globalThis.Date=RealDate; }
}
