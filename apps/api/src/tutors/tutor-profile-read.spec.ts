import { offlineHere } from '../../test/location-fixture.js';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { TutorsService } from './tutors.service.js';

describe('owned Tutor profile and legacy subject response', () => {
  it.each([null, { id: 'address', label: 'Home', address_line: 'Owned home address' }])('preserves nullable address object shape: %j', async address => {
    const findUnique = vi.fn().mockResolvedValue({
      id: 'tutor',
      availability_revision: 9n,
      user_addresses: address,
      users_tutor_profiles_user_idTousers: {
        display_name: 'Tutor',
        legal_name: 'Legal Name',
        identity_verification_status: 'verified',
      },
    });
    const tx = { tutor_profiles: { findUnique }, $executeRaw: vi.fn(), $queryRaw: vi.fn().mockResolvedValue([{ occupation: null }]) };
    const db = { $transaction: (work: (client: typeof tx) => Promise<unknown>) => work(tx) };
    const service = new TutorsService(db as unknown as PrismaService, offlineHere());
    expect(await service.getOwnProfile('owner')).toEqual({
      id: 'tutor',
      availability_revision: '9',
      user_addresses: address,
      users_tutor_profiles_user_idTousers: { display_name: 'Tutor' },
      tutorLegalName: 'Legal Name',
      occupation: null,
      currentSchoolWorkplaces: [],
    });
    expect(tx.$queryRaw).toHaveBeenCalledWith(expect.arrayContaining([expect.stringContaining('AS occupation')]), 'owner', 'tutor');
    expect(findUnique.mock.calls[0][0]).toMatchObject({
      where: { user_id: 'owner' }, select: { user_addresses: { where: { user_id: 'owner' } } },
    });
  });
  it.each([
    { tutor: null, subject: null, expected: 404 },
    { tutor: { id: 'owned-tutor' }, subject: null, expected: 404 },
    { tutor: { id: 'owned-tutor' }, subject: { subject_id: 'subject', subjects: { name: 'Math' } }, expected: 400 },
  ])('returns a controlled legacy PATCH error after ownership lookup: %j', async ({ tutor, subject, expected }) => {
    const db = {
      tutor_profiles: { findUnique: vi.fn().mockResolvedValue(tutor) },
      tutor_subjects: { findUnique: vi.fn().mockResolvedValue(subject) },
    };
    const service = new TutorsService(db as unknown as PrismaService, offlineHere());
    const rejection = expect(service.patchOwnSubject('owner', 'subject', {}));
    if (expected === 400) await rejection.rejects.toMatchObject({ status: 400, response: { code: 'EMPTY_TUTOR_SUBJECT_UPDATE' } });
    else await rejection.rejects.toMatchObject({ status: 404 });
    if (tutor) expect(db.tutor_subjects.findUnique).toHaveBeenCalledWith({
      where: { tutor_id_subject_id: { tutor_id: 'owned-tutor', subject_id: 'subject' } },
      select: { subject_id: true, subjects: { select: { name: true } } },
    });
    else expect(db.tutor_subjects.findUnique).not.toHaveBeenCalled();
  });
});
