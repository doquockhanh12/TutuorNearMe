import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptApiIncome, incomeChartRatio } from '../src/api/income.js';

test('API income projects exact backend summary without aggregating a limited page', () => {
  const month = { key: '2026-10', total: '9232379236109516800', lessonCount: 41,
    bySubject: [{subject: 'Math', total: '9232379236109516800',lessonCount:41}],
    topSubject: {subject:'Math',total:'9232379236109516800',lessonCount:41} };
  const summary={currentMonth:month,months:[month]};
  const before=structuredClone(summary);
  const report=adaptApiIncome(summary,[{id:'only-page-row',date:'2026-10-01',feePerSessionMinor:'9007199254740993'}]);
  assert.equal(report.currentMonth.total,9232379236109516800n);
  assert.equal(report.currentMonth.lessonCount,41);
  assert.equal(report.currentMonth.lessons.length,1);
  assert.equal(report.currentMonth.lessons[0].sessionFee,9007199254740993n);
  assert.deepEqual(summary,before);
  assert.equal(adaptApiIncome(summary,[]).currentMonth.total,9232379236109516800n);
});
test('display adapter never computes a fallback total from client rows',()=>{
  assert.equal(adaptApiIncome(undefined,[{date:'2026-10-01',feePerSessionMinor:'999999'}]).currentMonth.total,0n);
});
test('chart conversion is finite and bounded without rounding money',()=>{
  assert.equal(incomeChartRatio(9223372036854775807n,18446744073709551614n),0.5);
  assert.equal(incomeChartRatio(0n,0n),0);
  assert.equal(incomeChartRatio(-1n,100n),0);
  assert.equal(incomeChartRatio(101n,100n),1);
  assert.equal(incomeChartRatio(1n,3n),0.333333);
});
