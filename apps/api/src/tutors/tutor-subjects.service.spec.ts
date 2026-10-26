import { offlineHere } from '../../test/location-fixture.js';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { TutorsService } from './tutors.service.js';

function harness() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValueOnce([{ role: 'tutor', status: 'active' }]).mockResolvedValueOnce([{ id: 'tutor' }]).mockResolvedValueOnce([{ subject_id: 'subject', created_at: new Date('2030-01-01') }]),
    subjects: { findFirst: vi.fn().mockResolvedValue({ id: 'subject', name: 'Subject' }) },
    tutor_subjects: { findUnique: vi.fn().mockResolvedValue(null), count: vi.fn().mockResolvedValue(0) },
  };
  const db = { $transaction: vi.fn(async (work: (value: unknown) => unknown) => work(tx)) };
  return { tx, service: new TutorsService(db as unknown as PrismaService, offlineHere()) };
}

describe('teaching subject registration without tuition', () => {
  it('inserts only owned tutor and subject, with no price fallback', async () => {
    const h = harness();
    const result = await h.service.createOwnSubject('owner', { subjectId: 'subject' });
    const [sql, ...values] = h.tx.$queryRaw.mock.calls[2];
    expect(sql.join('')).toContain('INSERT INTO public.tutor_subjects (tutor_id, subject_id)');
    expect(sql.join('')).not.toContain('fee');
    expect(values).toEqual(['tutor', 'subject']);
    expect(result).toMatchObject({ subjectId: 'subject', subjectName: 'Subject' });
    expect(result).not.toHaveProperty('feePerSessionMinor');
  });
  it('preserves duplicate subject rejection', async () => {
    const h = harness(); h.tx.tutor_subjects.findUnique.mockResolvedValue({ subject_id: 'subject' } as never);
    await expect(h.service.createOwnSubject('owner', { subjectId: 'subject' })).rejects.toThrow(ConflictException);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(2);
  });
  it('preserves inactive/missing catalog rejection', async () => {
    const h = harness(); h.tx.subjects.findFirst.mockResolvedValue(null as never);
    await expect(h.service.createOwnSubject('owner', { subjectId: 'subject' })).rejects.toThrow(BadRequestException);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(2);
  });
  it('preserves the subject limit under the same Tutor lock', async () => {
    const h = harness(); h.tx.tutor_subjects.count.mockResolvedValue(30);
    await expect(h.service.createOwnSubject('owner', { subjectId: 'subject' })).rejects.toThrow(BadRequestException);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(2);
  });
});

describe('subject ownership under authoritative account lock', () => {
  it.each(['learner', 'admin'])('rejects stale role %s before catalog or insertion', async (role) => {
    const h = harness(); h.tx.$queryRaw.mockReset().mockResolvedValue([{ role, status: 'active' }]);
    await expect(h.service.createOwnSubject('owner', { subjectId: 'subject' })).rejects.toMatchObject({ status: 404 });
    expect(h.tx.subjects.findFirst).not.toHaveBeenCalled();
  });
  it('rejects a restricted account before insertion', async () => {
    const h = harness(); h.tx.$queryRaw.mockReset().mockResolvedValue([{ role: 'tutor', status: 'suspended' }]);
    await expect(h.service.createOwnSubject('owner', { subjectId: 'subject' })).rejects.toMatchObject({ status: 403 });
    expect(h.tx.subjects.findFirst).not.toHaveBeenCalled();
  });
  it('does not delete another tutor subject and rechecks status for deletion', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const tx = { $queryRaw: vi.fn(async (sql: TemplateStringsArray) => sql.join('').includes('FROM public.users') ? [{ role: 'tutor', status: 'active' }] : [{ id: 'owned-tutor' }]), tutor_subjects: { deleteMany } };
    const db = { $transaction: vi.fn(async (work: (value: unknown) => unknown) => work(tx)) };
    const service = new TutorsService(db as unknown as PrismaService, offlineHere());
    await expect(service.deleteOwnSubject('owner', 'someone-elses-subject')).rejects.toMatchObject({ status: 404 });
    expect(deleteMany).toHaveBeenCalledWith({ where: { tutor_id: 'owned-tutor', subject_id: 'someone-elses-subject' } });
  });
});
