import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { PageQueryDto } from '../common/read-api.js';
import { SavedTutorsService } from './saved-tutors.service.js';

describe('saved tutors service (unit adapter; DB runtime verified separately)', () => {
  const user = '11111111-1111-4111-8111-111111111111';
  const tutor = '33333333-3333-4333-8333-333333333333';
  let service: SavedTutorsService;
  const actor = { role: 'learner', status: 'active' };
  const tx = {
    $queryRaw: vi.fn(), $executeRaw: vi.fn(),
    tutor_profiles: { findUnique: vi.fn(), findFirst: vi.fn() },
    saved_tutors: { findMany: vi.fn(), deleteMany: vi.fn() },
  };
  const db = { ...tx, $transaction: vi.fn(async (work: (value: typeof tx) => Promise<void>) => work(tx)) };
  beforeEach(async () => {
    vi.resetAllMocks(); Object.assign(actor, { role: 'learner', status: 'active' });
    tx.$queryRaw.mockImplementation(async (sql: TemplateStringsArray) => sql.join('').includes('role, status') ? [actor] : []);
    tx.tutor_profiles.findUnique.mockResolvedValue({ user_id: '22222222-2222-4222-8222-222222222222' });
    tx.tutor_profiles.findFirst.mockResolvedValue({ id: tutor });
    tx.saved_tutors.findMany.mockResolvedValue([]);
    tx.saved_tutors.deleteMany.mockResolvedValue({ count: 0 });
    db.$transaction.mockImplementation(async work => work(tx));
    const module = await Test.createTestingModule({ providers: [SavedTutorsService, { provide: PrismaService, useValue: db }] }).compile();
    service = module.get(SavedTutorsService);
  });

  it('scopes pagination to own rows and active verified approved tutor summaries without contact/identity fields', async () => {
    await service.list(user, new PageQueryDto());
    const query = tx.saved_tutors.findMany.mock.calls[0][0];
    expect(query.where.learner_id).toBe(user);
    expect(query.where.tutor_profiles.is).toMatchObject({ moderation_status: 'approved', users_tutor_profiles_user_idTousers: { status: 'active', identity_verification_status: 'verified' } });
    expect(query.select.tutor_profiles.select.users_tutor_profiles_user_idTousers.select).toEqual({ display_name: true });
    expect(query.take).toBe(21);
  });

  it('allows unverified learners to save discoverable tutor and uses atomic conflict-ignore insert', async () => {
    await service.save(user, tutor); await service.save(user, tutor);
    const inserts = tx.$executeRaw.mock.calls.filter(call => call[0].join('').includes('INSERT INTO public.saved_tutors'));
    expect(inserts).toHaveLength(2);
    for (const insert of inserts) {
      expect(insert[0].join('')).toContain('ON CONFLICT (learner_id, tutor_id) DO NOTHING');
      expect(insert.slice(1)).toEqual([user, tutor]);
    }
  });

  it.each([{ role: 'tutor' }, { status: 'suspended' }])('rechecks active learner under lock %j', async change => {
    Object.assign(actor, change);
    await expect(service.save(user, tutor)).rejects.toMatchObject({ status: 403 });
    expect(tx.$executeRaw.mock.calls.filter(call => call[0].join('').includes('INSERT INTO public.saved_tutors'))).toHaveLength(0);
  });

  it('does not save hidden or unknown tutor', async () => {
    tx.tutor_profiles.findFirst.mockResolvedValue(null);
    await expect(service.save(user, tutor)).rejects.toMatchObject({ status: 404 });
    tx.tutor_profiles.findUnique.mockResolvedValue(null);
    await expect(service.save(user, tutor)).rejects.toMatchObject({ status: 404 });
    expect(tx.$executeRaw.mock.calls.filter(call => call[0].join('').includes('INSERT INTO public.saved_tutors'))).toHaveLength(0);
  });

  it('removal stays actor-owned and succeeds when saved row or tutor is absent', async () => {
    await service.remove(user, tutor); await service.remove(user, tutor);
    expect(tx.saved_tutors.deleteMany).toHaveBeenCalledWith({ where: { learner_id: user, tutor_id: tutor } });
    expect(tx.tutor_profiles.findUnique).not.toHaveBeenCalled();
  });

  it('never returns raw database errors', async () => {
    tx.$executeRaw.mockRejectedValue(new Error('private SQL credential'));
    await expect(service.save(user, tutor)).rejects.toMatchObject({ status: 503, message: 'Saved tutor operation unavailable' });
  });
});
