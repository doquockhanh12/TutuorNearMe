import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { TutorsService } from './tutors.service.js';

function harness() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValueOnce([{ id: 'tutor' }]).mockResolvedValueOnce([{ subject_id: 'subject', created_at: new Date('2030-01-01') }]),
    subjects: { findFirst: vi.fn().mockResolvedValue({ id: 'subject', name: 'Subject' }) },
    tutor_subjects: { findUnique: vi.fn().mockResolvedValue(null), count: vi.fn().mockResolvedValue(0) },
  };
  const db = { $transaction: vi.fn(async (work: (value: unknown) => unknown) => work(tx)) };
  return { tx, service: new TutorsService(db as unknown as PrismaService) };
}

describe('teaching subject registration without tuition', () => {
  it('inserts only owned tutor and subject, with no price fallback', async () => {
    const h = harness();
    const result = await h.service.createOwnSubject('owner', { subjectId: 'subject' });
    const [sql, ...values] = h.tx.$queryRaw.mock.calls[1];
    expect(sql.join('')).toContain('INSERT INTO public.tutor_subjects (tutor_id, subject_id)');
    expect(sql.join('')).not.toContain('fee');
    expect(values).toEqual(['tutor', 'subject']);
    expect(result).toMatchObject({ subjectId: 'subject', subjectName: 'Subject' });
    expect(result).not.toHaveProperty('feePerSessionMinor');
  });
  it('preserves duplicate subject rejection', async () => {
    const h = harness(); h.tx.tutor_subjects.findUnique.mockResolvedValue({ subject_id: 'subject' } as never);
    await expect(h.service.createOwnSubject('owner', { subjectId: 'subject' })).rejects.toThrow(ConflictException);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(1);
  });
  it('preserves inactive/missing catalog rejection', async () => {
    const h = harness(); h.tx.subjects.findFirst.mockResolvedValue(null as never);
    await expect(h.service.createOwnSubject('owner', { subjectId: 'subject' })).rejects.toThrow(BadRequestException);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(1);
  });
  it('preserves the subject limit under the same Tutor lock', async () => {
    const h = harness(); h.tx.tutor_subjects.count.mockResolvedValue(30);
    await expect(h.service.createOwnSubject('owner', { subjectId: 'subject' })).rejects.toThrow(BadRequestException);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
