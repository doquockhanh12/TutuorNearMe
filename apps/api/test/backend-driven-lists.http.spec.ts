import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTestApp, OTHER_ID, USER_ID, TUTOR_ID, project , READ_CONTEXT_HEADERS} from './read-test-app.js';

let h: Awaited<ReturnType<typeof createReadTestApp>>;
const conversations = { findMany: vi.fn().mockResolvedValue([]) };
beforeEach(async () => {
  h = await createReadTestApp({ chatV2: true }); Object.assign(h.db, { conversations }); conversations.findMany.mockReset().mockResolvedValue([]);
});
afterEach(async () => { await h.app.close(); });
const get = (path: string) => request(h.app.getHttpServer()).get(path).set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS);

describe('Backend driven request search/completion', () => {
  it('keeps Tutor ownership outside keyword OR and completion predicates before pagination', async () => {
    h.identity.role = 'tutor';
    expect((await get('/api/requests?q=%20To%C3%A1n%20&completion=completed&page=2&limit=1')).status).toBe(200);
    expect(h.db.tutoring_requests.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 1, take: 2, where: expect.objectContaining({
        tutor_profiles: { is: { user_id: USER_ID } },
        AND: [expect.objectContaining({ OR: expect.arrayContaining([
          { goal: { contains: 'Toán', mode: 'insensitive' } },
          { disciplines: { name: { contains: 'Toán', mode: 'insensitive' } } },
        ]) }), { status: 'accepted', lessons_lessons_request_idTotutoring_requests: {
          some: { status: { not: 'cancelled' } }, none: { status: { notIn: ['completed', 'cancelled'] } },
        } }],
      }),
    }));
  });
  it('incomplete is the complement of accepted-with-all-noncancelled-lessons-completed', async () => {
    await get('/api/requests?completion=incomplete&status=accepted');
    expect(h.db.tutoring_requests.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      learner_id: USER_ID, status: 'accepted', AND: [{ NOT: expect.objectContaining({ status: 'accepted' }) }],
    }) }));
  });
  it.each([
    { status: 'accepted', lessons: ['completed', 'completed'], completed: true },
    { status: 'accepted', lessons: ['completed', 'scheduled'], completed: false },
    { status: 'accepted', lessons: [], completed: false },
    { status: 'pending', lessons: ['completed'], completed: false },
  ])('annotates completion without exposing internal lesson relation: %j', async sample => {
    const row = { id: TUTOR_ID, status: sample.status, fee_per_session_minor: 9007199254740993n,
      request_schedule_slots: [], lessons_lessons_request_idTotutoring_requests: sample.lessons.map(status => ({ status })) };
    h.db.tutoring_requests.findMany.mockImplementation(async ({ select }) => [project(row, select)]);
    h.db.$queryRaw.mockResolvedValue([{id:TUTOR_ID,funding:{fundingStatus:'unfunded',amountMinor:'9007199254740993',currency:'VND',sessionCount:0,expiresAt:null}}]);
    const result = await get('/api/requests');
    expect(result.status).toBe(200); expect(result.body.data[0].completed).toBe(sample.completed);
    expect(result.body.data[0]).not.toHaveProperty('lessons_lessons_request_idTotutoring_requests');
    expect(result.body.data[0].fee_per_session_minor).toBe('9007199254740993');
  });
  it.each(['completion=unknown', 'q=' + 'a'.repeat(101), 'q=a&q=b', `ownerId=${OTHER_ID}`])('rejects invalid request query %s', async query => {
    expect((await get(`/api/requests?${query}`)).status).toBe(400); expect(h.db.tutoring_requests.findMany).not.toHaveBeenCalled();
  });
});

describe('Backend driven conversations', () => {
  it('ANDs owned active membership, id and keyword search before pagination', async () => {
    const result = await get(`/api/conversations?id=${TUTOR_ID}&q=%20b%C3%A0i%20h%E1%BB%8Dc%20&page=3&limit=2`);
    expect(result.status).toBe(200);
    expect(conversations.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 4, take: 3,
      where: expect.objectContaining({ kind: 'tutoring', id: TUTOR_ID,
        conversation_participants: { some: { user_id: USER_ID, left_at: null } },
        AND: [{ OR: [
          { conversation_participants: { some: { user_id: { not: USER_ID }, left_at: null,
            users: { display_name: { contains: 'bài học', mode: 'insensitive' } } } } },
          { messages: { some: { deleted_at: null, type: { in: ['text', 'custom_offer'] }, body: { contains: 'bài học', mode: 'insensitive' } } } },
        ] }],
      }),
    }));
  });
  it.each(['id=bad', 'q=' + 'a'.repeat(101), 'unread=true', `userId=${OTHER_ID}`])('rejects unsupported conversation query %s', async query => {
    expect((await get(`/api/conversations?${query}`)).status).toBe(400); expect(conversations.findMany).not.toHaveBeenCalled();
  });
});

describe('Backend driven wallet categories and complete ledger summary', () => {
  it.each([
    ['deposits', ['deposit']], ['escrows', ['escrow_hold', 'lesson_settlement']], ['refunds', ['refund']],
    ['withdrawals', ['payout_hold', 'payout', 'payout_reversal']], ['earnings', ['lesson_settlement']],
    ['compensations', ['cancellation_compensation']], ['payouts', ['payout_hold', 'payout', 'payout_reversal']],
  ])('filters category %s on owned posted transactions before pagination', async (category, types) => {
    const result = await get(`/api/wallet/me/transactions?category=${category}&page=2&limit=1`);
    expect(result.status).toBe(200);
    const [parts,...values]=h.db.$queryRaw.mock.calls[0];
    expect(parts.join('')).toContain('GROUP BY t.id,a.currency');
    expect(parts.join('')).toContain("a.account_type='user_available' AND t.status='posted'");
    expect(values[0]).toBe(USER_ID);expect(values).toContainEqual(types);
    expect(values.slice(-2)).toEqual([2,1]);
  });
  it('aggregates exact posted income/deposits by server calendar over all owned history rather than the current page', async () => {
    const monthly = [{
      key: '2026-10', label: 'T10', amount: '9007199254740993', deposit: '30000000', total: '18014398509481986',
      amount_exact: '9007199254740993.25', deposit_exact: '30000000.10', total_exact: '18014398509481986.50',
    }];
    h.db.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce(monthly);
    const result = await get('/api/wallet/me/transactions?category=refunds&summary=income&page=9&limit=1');
    expect(result.status).toBe(200); expect(result.body.data).toEqual([]);
    expect(result.body.summary).toEqual({ currency: 'VND', timezone: 'Asia/Ho_Chi_Minh',
      total: '18014398509481986', total_exact: '18014398509481986.50',
      months: [{ key: '2026-10', label: 'T10', amount: '9007199254740993', amount_exact: '9007199254740993.25' }],
      depositMonths: [{ key: '2026-10', label: 'T10', amount: '30000000', amount_exact: '30000000.10' }],
    });
    const [parts, ...values] = h.db.$queryRaw.mock.calls[1];
    const sql = parts.join('');
    expect(values).toEqual([USER_ID, 'VND']); expect(sql).toContain("t.status='posted'");
    expect(sql).toContain("a.account_type='user_available'"); expect(sql).toContain("interval '5 months'");
    expect(sql).toContain("'lesson_settlement','cancellation_compensation'");
    expect(sql).not.toContain('LIMIT'); expect(sql).not.toContain('OFFSET'); expect(sql).not.toContain('9007199254740993');
  });
  it.each(['category=unknown', 'summary=balance', `ownerId=${OTHER_ID}`])('rejects invalid wallet query %s', async query => {
    expect((await get(`/api/wallet/me/transactions?${query}`)).status).toBe(400); expect(h.db.ledger_entries.findMany).not.toHaveBeenCalled();
  });
});
