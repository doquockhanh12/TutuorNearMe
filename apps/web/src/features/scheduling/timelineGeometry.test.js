import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIMELINE_START,
  TIMELINE_END,
  COLLAPSED_HOUR_HEIGHT,
  EXPANDED_HOUR_HEIGHT,
  hourHeight,
  minuteToY,
  yToMinute,
  minuteSnap,
} from './timelineGeometry.js';

test('timeline uses 72px collapsed hours and expands one hour to 240px', () => {
  assert.equal(TIMELINE_START, 360);
  assert.equal(TIMELINE_END, 1440);
  assert.equal(COLLAPSED_HOUR_HEIGHT, 72);
  assert.equal(EXPANDED_HOUR_HEIGHT, 240);
  assert.equal(hourHeight(12, null), 72);
  assert.equal(hourHeight(12, 12), 240);
  assert.equal(hourHeight(11, 12), 72);
});

test('minute-to-y and y-to-minute invert each other in collapsed and expanded layouts', () => {
  for (const expanded of [null, 12]) {
    for (const minute of [360, 390, 720, 1080, 1117.5, 1440]) {
      assert.ok(Math.abs(yToMinute(minuteToY(minute, expanded), expanded) - minute) < 1e-9);
    }
  }
});

test('expanded hours snap to five minutes while collapsed hours snap to ten', () => {
  assert.equal(minuteSnap(1083, 12), 1085);
  assert.equal(minuteSnap(1086, 12), 1085);
  assert.equal(minuteSnap(1023, null), 1020);
  assert.equal(minuteSnap(1026, null), 1030);
});
