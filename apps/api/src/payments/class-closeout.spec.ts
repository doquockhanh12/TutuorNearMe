import { describe, expect, it } from 'vitest';
import { calculateClassCloseout, type CloseoutLesson } from './class-closeout.js';

const row = (id: string, feeHundredths: bigint, outcome: CloseoutLesson['outcome'], tutorAbsence: CloseoutLesson['tutorAbsence'] = 0,
  learnerAbsence: CloseoutLesson['learnerAbsence'] = 0): CloseoutLesson =>
  ({ requestId: 'one', id, feeHundredths, outcome, tutorAbsence, learnerAbsence });
function close(lessons: CloseoutLesson[], platformFeeBps = 0, chargeableTerminationBy: 'learner' | 'tutor' | null = null) {
  return calculateClassCloseout({ lessons, platformFeeBps, chargeableTerminationBy, requestId: 'one',
    reservedHundredths: lessons.reduce((sum, l) => sum + l.feeHundredths, 0n), expectedCount: lessons.length });
}
describe('class closeout amounts in hundredths of VND', () => {
  it('uses all six verified weights irrespective of order, then takes the fee after Tutor penalties', () => {
    const inputs = [row('taught', 1000001n, 'taught'), ...[1,1,1,1,1,2].map((w,i) =>
      row('miss' + i,100n,'refundable', w as 1 | 2))];
    const result = close(inputs,10000);
    expect(result).toMatchObject({ tutorAbsence: 291667n, learnerCompensation: 291667n, platformFee: 708334n, teachingIncome: 0n });
    expect(close(inputs.reverse(),10000)).toEqual(result);
  });
  it('charges Learner absence only against missed fees and keeps termination separate', () => {
    const result = close([row('a',500n,'refundable',0,1),row('b',500n,'refundable',0,1),row('c',500n,'refundable',0,2),
      row('other',800n,'refundable'),row('ended',1000n,'terminated'),row('done',600n,'taught')],1000,'learner');
    expect(result).toMatchObject({ learnerAbsence: 100n, learnerTermination: 200n, tutorCompensation: 300n,
      platformFee: 60n, teachingIncome: 540n, refund: 3000n });
  });
  it('rounds a half cent upward and derives the teaching remainder', () => {
    expect(close([row('a',1n,'taught')],5000)).toMatchObject({ platformFee: 1n, teachingIncome: 0n });
  });
  it('conserves all-taught tuition at zero, fractional, and full platform fees', () => {
    const lessons = [row('a',100n,'taught')];
    expect(close(lessons,0)).toMatchObject({ gross:100n, platformFee:0n, teachingIncome:100n });
    expect(close(lessons,5000)).toMatchObject({ gross:100n, platformFee:50n, teachingIncome:50n });
    expect(close(lessons,10000)).toMatchObject({ gross:100n, platformFee:100n, teachingIncome:0n });
  });
  it('caps the Tutor termination base at the smaller eligible pool', () => {
    expect(close([row('a',101n,'taught'),row('b',401n,'terminated')],1000,'tutor'))
      .toMatchObject({ tutorTermination: 20n, learnerCompensation: 20n, platformFee: 8n, teachingIncome: 73n, refund: 401n });
  });
  it('preserves amounts above the JS safe integer limit', () => {
    expect(close([row('taught',90071992547409933n,'taught')]).teachingIncome).toBe(90071992547409933n);
  });
  it('rejects duplicate lessons, cross-class data, nonconserving reserves and overlapping penalty bases', () => {
    const a = row('a',100n,'refundable');
    for (const invalid of [[a,a],[{...a,requestId:'other'}],[row('x',100n,'taught',0,2)],[row('x',100n,'taught',1)],[row('x',100n,'terminated',1)]])
      expect(()=>close(invalid)).toThrow('CLASS_CLOSEOUT_RECONCILIATION_REQUIRED');
    expect(()=>calculateClassCloseout({ lessons:[a], requestId:'one', expectedCount:1, platformFeeBps:0,
      chargeableTerminationBy:null, reservedHundredths:99n })).toThrow('CLASS_CLOSEOUT_RECONCILIATION_REQUIRED');
  });
});
