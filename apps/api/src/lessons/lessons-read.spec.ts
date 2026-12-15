import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { LessonsQueryDto } from './lessons-query.dto.js';
import { LessonsService } from './lessons.service.js';

const lessonId = '8496146f-5617-4824-96b9-5ee77031d0fc';
const learner = { userId: '9a087789-8499-43e9-8787-99193ea9663c', role: 'learner' } as AuthPrincipal;
const startsAt = new Date('2026-12-15T08:00:00Z');
const endsAt = new Date('2026-12-15T09:00:00Z');

function fixture() {
  const row = {
    id: lessonId, learner_id: learner.userId, status: 'in_progress', format: 'online',
    fee_per_session_minor: 9007199254740993n, starts_at: startsAt, ends_at: endsAt,
    meeting_url: 'https://meet.example/lesson', join_allowed: true,
    learner_name: 'Learner', tutor_name: 'Tutor', discipline_name: 'Mathematics',
    subject_name: null, level_name: 'High school', outcome: null, outcome_at: null,
    group_lesson_ids: [lessonId], group_revision: 'group-revision', group_starts_at: startsAt, group_ends_at: endsAt,
  };
  const tx = { $queryRaw: vi.fn().mockResolvedValue([row]), $executeRaw: vi.fn().mockResolvedValue(1) };
  const transaction = vi.fn((read: (client: typeof tx) => unknown, _options: unknown) => read(tx));
  return { service: new LessonsService({ $transaction: transaction } as never), tx, transaction };
}

describe('participant lesson read projection', () => {
  it('binds the participant again when retrying an expired calendar read', async () => {
    const h = fixture();
    h.tx.$queryRaw.mockRejectedValueOnce(Object.assign(new Error('Transaction expired'), { code: 'P2028' }));
    const result = await h.service.list(learner, new LessonsQueryDto());
    expect(result.data[0].id).toBe(lessonId);
    expect(h.transaction).toHaveBeenCalledTimes(2);
    expect(h.tx.$executeRaw.mock.calls[1]).toContain(learner.userId);
  });

  it('hydrates a list with one data read after binding the actor and preserves the response shape', async () => {
    const h = fixture();
    const result = await h.service.list(learner, new LessonsQueryDto());
    expect(h.tx.$executeRaw).toHaveBeenCalledOnce();
    expect(h.tx.$executeRaw.mock.calls[0]).toContain(learner.userId);
    expect(h.tx.$queryRaw).toHaveBeenCalledOnce();
    expect(h.transaction.mock.calls[0][1]).toMatchObject({ isolationLevel: 'RepeatableRead' });
    expect(result.data[0]).toMatchObject({
      id: lessonId, users: { display_name: 'Learner' },
      tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: 'Tutor' } },
      disciplines: { name: 'Mathematics' }, subjects: null, education_levels: { name: 'High school' },
      fee_per_session_minor: '9007199254740993', meeting_url: 'https://meet.example/lesson',
    });
    expect(result.data[0]).not.toHaveProperty('group_revision');
    expect(result.data[0]).not.toHaveProperty('attendanceGroup');
  });

  it('hydrates detail and attendance in one read and omits a tutor-only summary for learners', async () => {
    const h = fixture();
    const result = await h.service.detail(learner, lessonId);
    expect(h.tx.$queryRaw).toHaveBeenCalledOnce();
    expect(h.tx.$queryRaw.mock.calls[0]).toContain(lessonId);
    expect(result.attendanceGroup).toEqual({ groupLessonIds: [lessonId], groupRevision: 'group-revision', startsAt, endsAt });
    expect(result).not.toHaveProperty('expectedTeachingIncomeHundredths');
    expect(result).not.toHaveProperty('join_allowed');
  });
});
