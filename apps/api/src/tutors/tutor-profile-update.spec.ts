import { offlineHere } from '../../test/location-fixture.js';
import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { UpdateTutorProfileDto } from './dto/update-tutor-profile.dto.js';
import { TutorsService } from './tutors.service.js';

function harness(status = 'active', identity = 'unverified') {
  const tx = {
    $queryRaw: vi.fn(async (sql: TemplateStringsArray): Promise<Array<{ id?: string; role?: string; status?: string }>> => sql.join('').includes('FROM public.users') ? [{ role: 'tutor', status }] : [{ id: 'tutor' }]),
    tutor_profiles: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'tutor', session_minutes: 45 }), update: vi.fn().mockResolvedValue({}) },
    tutor_availability_slots: { findFirst: vi.fn().mockResolvedValue(null) },
    public_users: {
      findUniqueOrThrow: vi.fn().mockResolvedValue({ status, legal_name: 'Legal Name', date_of_birth: new Date('2000-01-01'), identity_verification_status: identity }),
      update: vi.fn().mockResolvedValue({ id: 'user', date_of_birth: new Date('2001-01-01') }),
    },
    user_addresses: { create: vi.fn().mockResolvedValue({ id: 'address', address_line: 'New home address' }) },
    user_identity_documents: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  const prisma = { tutor_profiles: { findFirst: vi.fn().mockResolvedValue(status === 'active' ? { id: 'tutor' } : null) }, $transaction: vi.fn(async (work: (tx: unknown) => unknown) => work(tx)) };
  const here = offlineHere();
  return { tx, here, prisma, service: new TutorsService(prisma as unknown as PrismaService, here) };
}

describe('owned tutor profile updates', () => {
  it('geocodes and persists an owned base address without exposing the private coordinates', async () => {
    const h = harness(); const geocode = vi.spyOn(h.here, 'geocode').mockResolvedValue({ lat: 10.7, lng: 106.6 });
    const result = await h.service.updateOwnProfile('user', { addressLine: ' 123  Synthetic Street ' });
    expect(geocode).toHaveBeenCalledWith('123 Synthetic Street');
    expect(geocode.mock.invocationCallOrder[0]).toBeLessThan(h.prisma.$transaction.mock.invocationCallOrder[0]);
    expect(h.tx.user_addresses.create).toHaveBeenCalledWith(expect.objectContaining({ data: { user_id: 'user', label: 'Home', address_line: '123 Synthetic Street', latitude: 10.7, longitude: 106.6 } }));
    expect(result.geocodingStatus).toBe('resolved'); expect(JSON.stringify(result)).not.toMatch(/latitude|longitude/);
  });
  it('updates only allowed teaching fields and display name without KYC writes', async () => {
    const h = harness();
    const result = await h.service.updateOwnProfile('user', { displayName: ' Tutor Name ', bio: '', university: '', major: '', teachingApproach: 'Practice', sessionMinutes: 90 });
    expect(h.tx.tutor_profiles.update).toHaveBeenCalledWith({ where: { id: 'tutor' }, data: { bio: '', university: '', major: '', teaching_approach: 'Practice', session_minutes: 90 } });
    expect(h.tx.public_users.update).toHaveBeenCalledWith({ where: { id: 'user' }, data: { display_name: 'Tutor Name' }, select: { id: true } });
    expect(h.tx.user_identity_documents.findFirst).not.toHaveBeenCalled();
    expect(result.identityCorrection).toBeNull();
  });
  it('preserves address-only updates', async () => {
    const h = harness();
    expect(await h.service.updateOwnProfile('user', { addressLine: 'New home address' })).toMatchObject({ address: { id: 'address', addressLine: 'New home address' } });
    expect(h.tx.tutor_profiles.update).toHaveBeenCalledWith({ where: { id: 'tutor' }, data: { base_address_id: 'address' } });
  });
  it('rechecks active status under the user row lock', async () => {
    const h = harness('suspended');
    await expect(h.service.updateOwnProfile('user', { bio: 'New bio' })).rejects.toThrow(ForbiddenException);
    expect(h.tx.tutor_profiles.update).not.toHaveBeenCalled();
    expect(h.tx.public_users.update).not.toHaveBeenCalled();
  });
  it('preserves verified DOB correction requirement and never changes legal name directly', async () => {
    const h = harness('active', 'verified');
    await expect(h.service.updateOwnProfile('user', { dateOfBirth: '2001-01-01' })).rejects.toThrow(BadRequestException);
    await expect(h.service.updateOwnProfile('user', { requestedLegalName: 'Correct Name', correctionReason: 'Recognition error correction' })).rejects.toThrow(ConflictException);
    expect(h.tx.public_users.update).not.toHaveBeenCalled();
  });
  it('rejects nulls, invalid durations, overlong fields and unknown protected writes', async () => {
    for (const input of [{ bio: null }, { university: null }, { major: null }, { teachingApproach: null }, { displayName: null }, { sessionMinutes: null }, { sessionMinutes: 60 }, { displayName: 'x' }, { displayName: 'x'.repeat(151) }, { bio: 'x'.repeat(5001) }, { university: 'x'.repeat(201) }, { major: 'x'.repeat(201) }, { teachingApproach: 'x'.repeat(5001) }, { baseFeeMinor: 100 }, { legalName: 'Forbidden' }, { moderationStatus: 'approved' }]) {
      expect((await validate(Object.assign(new UpdateTutorProfileDto(), input), { whitelist: true, forbidNonWhitelisted: true })).length).toBeGreaterThan(0);
    }
    expect(await validate(Object.assign(new UpdateTutorProfileDto(), { bio: '', university: '', major: '', teachingApproach: '', sessionMinutes: 45 }))).toEqual([]);
  });
});

describe('tutor profile evidence and schedule protection', () => {
  it('changes legacy profile duration without reading or mutating published availability', async () => {
    const h = harness();
    h.tx.tutor_availability_slots.findFirst.mockResolvedValue({ id: 'slot' });
    await h.service.updateOwnProfile('user', { sessionMinutes: 90 });
    expect(h.tx.tutor_profiles.update).toHaveBeenCalledWith({ where: { id: 'tutor' }, data: { session_minutes: 90 } });
    expect(h.tx.tutor_availability_slots.findFirst).not.toHaveBeenCalled();
    expect(h.tx.public_users.update).not.toHaveBeenCalled();
  });
  it('routes recognized DOB before verified through correction, with no direct identity write', async () => {
    const h = harness('active', 'pending');
    h.tx.user_identity_documents.findFirst.mockResolvedValue({ id: 'evidence' });
    h.tx.$queryRaw.mockReset().mockResolvedValueOnce([{ role: 'tutor', status: 'active' }])
      .mockResolvedValueOnce([{ id: 'tutor' }]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'correction', status: 'pending' }]);
    const result = await h.service.updateOwnProfile('user', { dateOfBirth: '2001-01-01', correctionReason: 'Document recognition error' });
    expect(result.identityCorrection).toEqual({ id: 'correction', status: 'pending' });
    expect(result.dateOfBirth).toBe('2000-01-01');
    expect(h.tx.public_users.update).not.toHaveBeenCalled();
    expect(h.tx.user_identity_documents.findFirst.mock.calls[0][0]).toMatchObject({ where: { user_id: 'user', extracted_date_of_birth: { not: null } } });
  });
  it('requires correction reason even before verified when a DOB has been recognized', async () => {
    const h = harness(); h.tx.user_identity_documents.findFirst.mockResolvedValue({ id: 'evidence' });
    await expect(h.service.updateOwnProfile('user', { dateOfBirth: '2001-01-01' })).rejects.toMatchObject({ status: 400 });
    expect(h.tx.public_users.update).not.toHaveBeenCalled();
  });
  it('permits manually supplying DOB when no document recognized it', async () => {
    const h = harness();
    await h.service.updateOwnProfile('user', { dateOfBirth: '2001-01-01' });
    expect(h.tx.public_users.update).toHaveBeenCalledWith(expect.objectContaining({ data: { date_of_birth: new Date('2001-01-01') } }));
  });
  it('rejects a stale role inside the transaction without any write', async () => {
    const h = harness(); h.tx.$queryRaw.mockReset().mockResolvedValue([{ role: 'learner', status: 'active' }]);
    await expect(h.service.updateOwnProfile('user', { bio: 'test' })).rejects.toMatchObject({ status: 404 });
    expect(h.tx.tutor_profiles.update).not.toHaveBeenCalled();
  });
});
