import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
const require=createRequire(new URL('../../../api/package.json',import.meta.url));
const {ConfigService}=require('@nestjs/config');
const dist=resolve(process.env.S1_API_DIST || 'tmp/s3-integrated/apps/api/dist');
const {SchedulingRoutingService}=await import(pathToFileURL(resolve(dist,'scheduling/scheduling-routing.service.js')));
const {solveSchedulingBatch}=await import(pathToFileURL(resolve(dist,'scheduling/scheduling.js')));
const minute=60000, week=7*86400000;
const first=Date.parse('2030-01-07T09:00:00Z');
const make=(start,locationId)=>({startsAt:new Date(start),endsAt:new Date(start+60*minute),locationId,online:false});

test('DV-08 synthetic directional home route exceeds gap without losing existing lessons', async()=>{
  const commitments=Array.from({length:4},(_,i)=>make(first+i*week,'home-a'));
  const sessions=Array.from({length:4},(_,i)=>make(first+i*week+70*minute,'home-b'));
  const input={candidates:[{id:'candidate',learnerId:'learner',expectedTutorNetIncome:720000n,sessions}],tutorCommitments:commitments,learnerCommitments:{}};
  const snapshot=JSON.stringify(commitments);
  assert.ok(commitments.every((slot,i)=>slot.endsAt<sessions[i].startsAt));
  assert.ok(commitments.every((slot,i)=>sessions[i].startsAt-slot.endsAt===600000));
  const locations=[{id:'home-a',user_id:'a',latitude:10,longitude:106,updated_at:new Date()},
    {id:'home-b',user_id:'b',latitude:10.1,longitude:106.1,updated_at:new Date()}];
  async function solve(lastSeconds) {
    const calls=[];
    const provider={isConfigured:()=>true,timedMatrix:async(origin,points,departure,transport)=>{
      calls.push({origin,points,departure:departure.toISOString(),transport});
      return points.map(point=>point ? (departure.getTime()===commitments[3].endsAt.getTime()?lastSeconds:600) : null);
    }};
    const service=new SchedulingRoutingService(provider,new ConfigService({SCHEDULING_TRANSPORT_MODE:'car'}));
    const route=await service.prepare(input,locations);
    const result=solveSchedulingBatch({...input,travelSeconds:route});
    assert.equal(JSON.stringify(commitments),snapshot);
    assert.ok(calls.length>0);
    assert.ok(calls.every(call=>call.transport==='car'));
    assert.ok(calls.some(call=>call.origin.lat===10 && call.points[0].lat===10.1 && call.departure===commitments[3].endsAt.toISOString()));
    return result;
  }
  assert.deepEqual((await solve(601)).winnerIds,[]);
  assert.deepEqual((await solve(600)).winnerIds,['candidate']);
  assert.deepEqual((await solve(599)).winnerIds,['candidate']);
});
