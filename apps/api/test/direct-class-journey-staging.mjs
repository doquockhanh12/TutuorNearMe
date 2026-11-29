import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { advanceStagingJourney, runStagingJourney } from './class-lifecycle-journey-staging.mjs';

const { positionals: [stage, statePath, firstStart], values } = parseArgs({ allowPositionals: true, options: {
  port: { type: 'string', default: '44591' }, fixture: { type: 'boolean' }, photo: { type: 'string' },
  'build-path': { type: 'string' },
  'penalty-fixture': { type: 'boolean' },
  'run-financial-workers': { type: 'boolean' }, 'settle-when-due': { type: 'boolean' },
  'financial-request': { type: 'string', multiple: true },
} });
const start = new Date(firstStart);
assert.ok(Number.isFinite(start.getTime()), 'Provide an ISO first lesson time');
const slot = {
  weekday: new Date(start.getTime() + 7 * 60 * 60 * 1000).getUTCDay() || 7,
  startsAt: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(start),
};
const price = 60000n;
const tuition = price * 4n;
const penaltyFixture=values['penalty-fixture']===true;
if (penaltyFixture) assert.equal(values.fixture,true,'Penalty test content is restricted to the sandbox fixture');

const options = {
  stage, statePath, port: Number(values.port), firstStart, format: 'online', fixture: values.fixture, photoPath: values.photo,
  buildPath: values['build-path'],
  runFinancialWorkers: values['run-financial-workers'], settleWhenDue: values['settle-when-due'],
  financialRequests: values['financial-request'] ?? [],
};
const output = result => console.log(JSON.stringify(result, null, 2));
if (stage === 'advance') {
  await advanceStagingJourney(options, output);
} else {
  output(await runStagingJourney({ ...options, open }));
}

async function open(context) {
  const { call, learner, tutor, state, save, operation, waitForBinding, available } = context;
  if (!state.requestId) {
    const offering = await call('POST', '/tutors/me/offerings', tutor, {
      operationId: operation('offering'), disciplineId: '625bb392-d991-4fb5-9aba-6c8d900393b5',
      skillLevelIds: ['7ccf9bad-67df-45ec-8bbb-56bfdc77b7c2'],
      title: penaltyFixture ? 'Staging QA - Hàng đợi trong tìm kiếm đồ thị' : 'Staging QA - Tìm đường với Python',
      description: penaltyFixture
        ? 'Xây dựng hàng đợi BFS, kiểm tra đường đi ngắn nhất và giải thích chi phí bộ nhớ.'
        : 'Thực hành biểu diễn mê cung bằng ma trận và viết thuật toán tìm kiếm theo chiều rộng.',
      feePerSessionMinor: String(price), sessionMinutes: 15, formats: ['online'], status: 'active',
      schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [slot] },
    }, 201);
    state.offeringId = offering.id;
    save();
    assert.equal(offering.status, 'active');
    const tutorProfile = await call('GET', '/tutors/me/profile', tutor, undefined, 200);
    assert.ok(tutorProfile.id);
    const offeringView = await call('GET', `/tutors/${tutorProfile.id}/offerings/${offering.id}`, learner, undefined, 200);
    const weekSlot = offeringView.schedule.weeklySlots.find(item => item.weekday === slot.weekday && item.startsAt === slot.startsAt);
    assert.ok(weekSlot?.id);
    const request = await call('POST', '/requests', learner, {
      operationId: operation('request'), offeringId: offering.id, format: 'online',
      goal: 'Viết thuật toán tìm đường ngắn nhất bằng BFS trên một mê cung 4×4 và giải thích kết quả.',
      scheduleSlotIds: [weekSlot.id],
    }, 201);
    assert.equal(request.status, 'pending');
    state.requestId = request.id;
    save();
  }
  if (!state.batchId) {
    await call('POST', `/requests/${state.requestId}/accept`, tutor, { operationId: operation('consent') }, 200);
    const openingBalance = await available(learner);
    if (state.depositAmountMinor === undefined) {
      state.depositAmountMinor = String(openingBalance < tuition ? tuition - openingBalance : 0n);
      save();
    }
    if (BigInt(state.depositAmountMinor) > 0n) {
      const deposit = await call('POST', '/payments/intents', learner, {
        operationId: operation('sandbox-deposit'), amountMinor: state.depositAmountMinor, currency: 'VND',
      }, 201);
      assert.ok(deposit.id);
      const processed = await call('POST', `/payments/${deposit.id}/process`, learner, {
        operationId: operation('sandbox-deposit-process'),
      }, 200, 201);
      assert.notEqual(processed.status, 'pending');
    }
    const funded = await call('POST', `/requests/${state.requestId}/fund`, learner, { operationId: operation('fund') }, 200);
    assert.equal(funded.requestId ?? funded.id, state.requestId);
    state.batchId = funded.scheduling?.batchId ?? funded.batchId;
    assert.ok(state.batchId);
    save();
  }
  return waitForBinding(state.requestId);
}
