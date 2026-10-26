import { offlineLocationProviders } from '../../test/location-fixture.js';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { validate } from 'class-validator';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateTutorProfileDto } from './dto/update-tutor-profile.dto.js';
import { TutorsService } from './tutors.service.js';

const level = '12345678-1234-4234-8234-123456789abc';
async function harness() {
  const state = { activeLevel: true, role: 'tutor', status: 'active' };
  const tx = {
    $queryRaw: vi.fn(async (sql: TemplateStringsArray) => {
      const text = sql.join('');
      if (text.includes('FROM public.users')) return [{ role: state.role, status: state.status }];
      if (text.includes('FROM public.education_levels')) return state.activeLevel ? [{ id: level }] : [];
      if (text.includes('has_pending_request')) return [{ has_pending_request: false, has_application: false }];
      return [{ id: 'owned-tutor' }];
    }),
    $executeRaw: vi.fn().mockResolvedValue(1),
    tutor_profiles: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'owned-tutor', session_minutes: 45, availability_revision: 0n }), update: vi.fn() },
    public_users: { findUniqueOrThrow: vi.fn().mockResolvedValue({ status: 'active', date_of_birth: null, identity_verification_status: 'unverified' }) },
    tutor_formats: { deleteMany: vi.fn() },
    tutor_levels: { deleteMany: vi.fn() },
    tutor_availability_slots: { findMany: vi.fn().mockResolvedValue([]), createMany: vi.fn(), updateMany: vi.fn() },
    confirmed_schedule_slots: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  const db = { $transaction: vi.fn(async (work: (client: typeof tx) => unknown) => work(tx)) };
  const module = await Test.createTestingModule({ providers: [...offlineLocationProviders(),TutorsService, { provide: PrismaService, useValue: db }] }).compile();
  return { state, tx, db, service: module.get(TutorsService) };
}

afterEach(() => vi.restoreAllMocks());
describe('Tutor setup without modifying eligibility or tuition', () => {
  it('atomically replaces only owned teaching formats and active levels', async () => {
    const h = await harness();
    const result = await h.service.updateOwnProfile('owner', { formats: ['online'], educationLevelIds: [level], experienceMonths: 24 });
    expect(h.tx.tutor_formats.deleteMany).toHaveBeenCalledWith({ where: { tutor_id: 'owned-tutor' } });
    expect(h.tx.tutor_levels.deleteMany).toHaveBeenCalledWith({ where: { tutor_id: 'owned-tutor' } });
    expect(h.tx.tutor_profiles.update).toHaveBeenCalledWith({ where: { id: 'owned-tutor' }, data: { experience_months: 24 } });
    expect(h.tx.$executeRaw.mock.calls.map(([sql, ...values]) => ({ sql: sql.join(''), values }))).toEqual([
      { sql: expect.stringContaining('INSERT INTO public.tutor_formats (tutor_id, format)'), values: ['owned-tutor', 'online'] },
      { sql: expect.stringContaining('INSERT INTO public.tutor_levels (tutor_id, education_level_id)'), values: ['owned-tutor', level] },
    ]);
    expect(result).toMatchObject({ formats: ['online'], educationLevelIds: [level], experience_months: 24 });
    expect(result).not.toHaveProperty('moderation_status');
    expect(result).not.toHaveProperty('identity_verification_status');
  });
  it('rejects unavailable catalog levels before any write and permits explicit empty replacement', async () => {
    const h = await harness(); h.state.activeLevel = false;
    await expect(h.service.updateOwnProfile('owner', { formats: ['online'], educationLevelIds: [level] })).rejects.toMatchObject({ status: 400 });
    expect(h.tx.tutor_formats.deleteMany).not.toHaveBeenCalled();
    expect(h.tx.$executeRaw).not.toHaveBeenCalled();
    await h.service.updateOwnProfile('owner', { formats: [], educationLevelIds: [] });
    expect(h.tx.tutor_levels.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { tutor_id: 'owned-tutor' } });
    expect(h.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it.each([{ role: 'learner', status: 'active', expected: 404 }, { role: 'tutor', status: 'suspended', expected: 403 }])('rechecks current account authority before setup writes: %j', async ({ role, status, expected }) => {
    const h = await harness(); Object.assign(h.state, { role, status });
    await expect(h.service.updateOwnProfile('owner', { formats: ['online'] })).rejects.toMatchObject({ status: expected });
    expect(h.tx.tutor_formats.deleteMany).not.toHaveBeenCalled();
    expect(h.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('rejects null, duplicate, unknown, overlarge and protected fields', async () => {
    for (const input of [{ formats: null }, { formats: ['remote'] }, { formats: ['online', 'online'] }, { educationLevelIds: [level, level] },
      { educationLevelIds: [level, level.toUpperCase()] }, { educationLevelIds: ['invalid'] }, { educationLevelIds: null }, { educationLevelIds: Array(31).fill(level) },
      { experienceMonths: -1 }, { experienceMonths: 1.5 }, { experienceMonths: 2147483648 }, { experienceMonths: null },
      { moderationStatus: 'approved' }, { identityVerificationStatus: 'verified' }, { area: 'City' }, { feeMinor: '100' }]) {
      expect((await validate(Object.assign(new UpdateTutorProfileDto(), input), { whitelist: true, forbidNonWhitelisted: true })).length).toBeGreaterThan(0);
    }
    expect(await validate(Object.assign(new UpdateTutorProfileDto(), { formats: [], educationLevelIds: [level], experienceMonths: 0 }))).toEqual([]);
  });
});

describe('retired shared availability', () => {
  it('rejects reads and writes without accessing the shared pool', async () => {
    const h = await harness();
    await expect(h.service.getOwnAvailability('owner', new Date(), new Date())).rejects.toMatchObject({ status: 410, response: { code: 'GLOBAL_AVAILABILITY_REMOVED' } });
    await expect(h.service.updateOwnAvailability('owner', { expectedRevision: '0', from: '', to: '', slots: [] })).rejects.toMatchObject({ status: 410, response: { code: 'GLOBAL_AVAILABILITY_REMOVED' } });
    expect(h.db.$transaction).not.toHaveBeenCalled();
    expect(h.tx.tutor_availability_slots.findMany).not.toHaveBeenCalled();
    expect(h.tx.tutor_availability_slots.createMany).not.toHaveBeenCalled();
  });
});
