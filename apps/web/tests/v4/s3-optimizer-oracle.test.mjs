import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
const root = resolve(process.env.S1_API_DIST || 'tmp/s3-integrated/apps/api/dist');
const { solveSchedulingBatch } = await import(pathToFileURL(resolve(root,'scheduling/scheduling.js')));
const day = 86400000, week = 7 * day, hour = 3600000, minute = 60000;
const base = Date.parse('2030-01-07T11:00:00Z');
const sessions = (days, offset = 0) => Array.from({length:4},(_,w)=>days.map(d=>{
  const start = base + w*week + d*day + offset;
  return {startsAt:new Date(start),endsAt:new Date(start+45*minute),locationId:null,online:true};
})).flat();
const overlaps = (a,b) => +a.startsAt < +b.endsAt && +b.startsAt < +a.endsAt;

// Enumerate all subsets independently, checking tutor/learner commitments and online transition gaps.
function oracle(candidates, tutorCommitments, learnerCommitments) {
  const feasible = [];
  for (let mask=0; mask < 2**candidates.length; mask++) {
    const chosen = candidates.filter((_,i)=>(mask & (1<<i)) !== 0);
    const inserted = chosen.flatMap(item=>item.sessions.map(slot=>({ ...slot, learnerId:item.learnerId, inserted:true })));
    let ok = true;
    for (const item of chosen) for (const slot of item.sessions) {
      if ((learnerCommitments[item.learnerId] || []).some(existing=>overlaps(slot,existing))) ok=false;
    }
    const schedule = [...tutorCommitments.map(slot=>({...slot,inserted:false})), ...inserted].sort((a,b)=>+a.startsAt - +b.startsAt);
    for (let i=1; i<schedule.length; i++) {
      const a=schedule[i-1], b=schedule[i];
      if (overlaps(a,b)) ok=false;
      if ((a.inserted || b.inserted) && +b.startsAt - +a.endsAt < 15*minute) ok=false;
    }
    if (ok) feasible.push({ ids:chosen.map(x=>x.id).sort(), income:chosen.reduce((sum,x)=>sum+x.expectedTutorNetIncome,0n) });
  }
  const max = feasible.reduce((best,x)=>x.income>best?x.income:best,0n);
  return { max, best:feasible.filter(x=>x.income===max) };
}

test('TF-MATCH-03 TF-MATCH-05 MAT-04 optimizer matches independent subset oracle', () => {
  const commitments = sessions([1]);
  const learners = { shared: sessions([1]) };
  const a = {id:'a',learnerId:'shared',expectedTutorNetIncome:2160000n,sessions:sessions([0,2,5])};
  const b = {id:'b',learnerId:'shared',expectedTutorNetIncome:1800000n,sessions:sessions([0,2,5],15*minute)};
  const c = {id:'c',learnerId:'shared',expectedTutorNetIncome:720000n,sessions:sessions([3])};
  assert.equal(a.sessions.length,12);
  assert.equal(b.sessions.length,12);
  assert.equal(c.sessions.length,4);
  for (const rival of [b,{...b,expectedTutorNetIncome:a.expectedTutorNetIncome}]) {
    const candidates=[a,rival,c];
    const expected=oracle(candidates,commitments,learners);
    assert.equal(expected.max,2880000n);
    assert.equal(expected.best.length,rival.expectedTutorNetIncome===a.expectedTutorNetIncome?2:1);
    for (const order of [candidates,[...candidates].reverse()]) {
      const actual=solveSchedulingBatch({candidates:order,tutorCommitments:commitments,learnerCommitments:learners,travelSeconds:()=>undefined});
      assert.equal(actual.provenOptimal,true);
      assert.equal(actual.totalExpectedTutorNetIncome,expected.max);
      assert.ok(expected.best.some(best=>JSON.stringify(best.ids)===JSON.stringify([...actual.winnerIds].sort())));
      assert.equal(actual.winnerIds.length,2);
    }
  }
});
