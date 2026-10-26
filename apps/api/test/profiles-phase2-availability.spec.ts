import { offlineHere } from './location-fixture.js';
import { describe, expect, it, vi } from 'vitest';
import { TutorsService } from '../src/tutors/tutors.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';

describe('retired global availability contract', () => {
  it('returns an explicit retirement error without opening a transaction or touching historical slots', async () => {
    const db = { $transaction: vi.fn(), tutor_availability_slots: { findMany: vi.fn(), updateMany: vi.fn(), createMany: vi.fn() } };
    const service = new TutorsService(db as unknown as PrismaService, offlineHere());
    await expect(service.getOwnAvailability('owner', new Date(), new Date())).rejects.toMatchObject({ status: 410, response: { code: 'GLOBAL_AVAILABILITY_REMOVED' } });
    await expect(service.updateOwnAvailability('owner', { expectedRevision: '0', from: '2035-01-01T00:00:00Z', to: '2035-01-02T00:00:00Z', slots: [] })).rejects.toMatchObject({ status: 410, response: { code: 'GLOBAL_AVAILABILITY_REMOVED' } });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.tutor_availability_slots.findMany).not.toHaveBeenCalled();
    expect(db.tutor_availability_slots.updateMany).not.toHaveBeenCalled();
    expect(db.tutor_availability_slots.createMany).not.toHaveBeenCalled();
  });
});
