import test from 'node:test';
import assert from 'node:assert/strict';
import { tutorSearchQuery, classSearchQuery } from '../src/api/search-query.js';
import { distanceLabel } from '../src/api/distance.js';
import { mapTutor, mapClass } from '../src/api/learner.js';
test('HERE filters are submitted as server query parameters and survive pagination', () => {
  assert.deepEqual(tutorSearchQuery({ query:'Math', format:'Tại nhà', maxDistanceKm:'5', sortBy:'distance' }, {}, 3), { q:'Math',format:'in_person',maxDistanceKm:'5',sort:'distance_asc',page:3,limit:20 });
  assert.deepEqual(classSearchQuery({ format:'offline', maxDistanceKm:'10', sort:'distance' }, {}, 2), {format:'in_person',maxDistanceKm:'10',sort:'distance_asc',page:2,limit:20});
  assert.equal(tutorSearchQuery({ format:'online',maxDistanceKm:'5' }).maxDistanceKm,undefined);
  assert.equal(classSearchQuery({ format:'online',maxDistanceKm:'5' }).maxDistanceKm,undefined);
});
test('distance labels distinguish online, precise HERE estimates and unknown routes', () => {
  assert.equal(distanceLabel({ distanceKm:5.2, travelMinutes:18 }), '5,2 km · khoảng 18 phút');
  assert.equal(distanceLabel({distanceKm:null,travelMinutes:null}), 'Chưa xác định khoảng cách');
  assert.equal(distanceLabel({distanceKm:0,travelMinutes:0,distanceStatus:'online'}), 'Trực tuyến');
  assert.equal(distanceLabel({},true), 'Trực tuyến');
});
test('search adapters retain server estimates without calculating locations or collapsing offerings', () => {
  const values={distanceKm:5.2,travelMinutes:18,distanceStatus:'available'};
  const a=mapTutor({ id:'t',offeringId:'a',...values }),b=mapTutor({ id:'t',offeringId:'b',...values });
  assert.notEqual(a.id,b.id); assert.equal(a.distanceKm,5.2); assert.equal(b.travelMinutes,18);
  const post=mapClass({id:'class',...values},{id:'t'}); assert.equal(post.distanceStatus,'available');
  assert.equal('latitude' in a,false); assert.equal('longitude' in post,false);
});
