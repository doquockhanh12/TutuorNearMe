
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateLearnerProfileDto } from './dto/update-learner-profile.dto.js';
import { HereLocationService } from '../common/here-location.service.js';
import { GEO_MAX_AGE_MS } from '../common/marketplace-distance.service.js';
import { assertScopedSession, lockScopedSession } from '../auth/auth-scope.js';
import { databaseErrorCode } from '../common/database-error.js';

type StudentProfile = {
  fullName: string;
  ageCategory: 'adult' | 'minor';
  schoolAttendance: 'enrolled' | 'not_enrolled';
  schoolId: string | null;
  schoolName: string | null;
  schoolStatus: 'active' | 'archived' | null;
  schoolCatalogRevision: number | null;
  educationLevelId: string | null;
  educationLevelName: string | null;
  authorizedToEnroll: true;
  voluntaryParticipation: true;
  guardianConsent: boolean | null;
  revision: number;
};

@Injectable()
export class LearnersService {
  constructor(private readonly prisma: PrismaService, private readonly here: HereLocationService) {}

  async getOwnProfile(userId: string) {
    const user = await this.prisma.public_users.findFirst({
      where: { id: userId, role: 'learner' },
      select: {
        id: true,
        display_name: true,
        legal_name: true,
        identity_verification_status: true,
        email: true,
        phone_e164: true,
        role: true,
        status: true,
        timezone: true,
        default_address_id: true,
        learner_profiles: { select: { account_type: true } },
        user_addresses: {
          where: { user_id: userId },
          select: { id: true, label: true, address_line: true },
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
          take: 20,
        },
      },
    });
    if (!user) throw new NotFoundException('Learner profile not found');
    if (user.default_address_id && !user.user_addresses?.some(row => row.id === user.default_address_id)) {
      const current = await this.prisma.user_addresses.findFirst({ where: { id: user.default_address_id, user_id: userId }, select: { id: true, label: true, address_line: true } });
      if (current) user.user_addresses = [current, ...(user.user_addresses || []).slice(0, 19)];
    }
    const studentProfile = user.status === 'active' ? await this.prisma.$transaction(async tx => {
      await lockScopedSession(tx, userId);
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id', ${userId}, true)`;
      const [row] = await tx.$queryRaw<Array<{ profile: StudentProfile | null }>>`
        SELECT tnm_private.learner_student_profile_for_owner(${userId}::uuid) AS profile`;
      return row?.profile ?? null;
    }) : null;
    const { legal_name, identity_verification_status, ...profile } = user;
    return { ...profile, registrantName: identity_verification_status === 'verified' ? legal_name : null, studentProfile };
  }

  async updateOwnProfile(userId: string, input: UpdateLearnerProfileDto) {
    const displayName = input.displayName?.replace(/\s+/g, ' ').trim();
    const addressLine = input.addressLine?.normalize('NFKC').replace(/\s+/gu, ' ').trim();

    if (displayName === undefined && addressLine === undefined && input.accountType === undefined
      && input.studentProfile === undefined) {
      throw new BadRequestException({
        code: 'EMPTY_PROFILE_UPDATE',
        message: 'At least one editable field is required',
      });
    }
    if (displayName !== undefined && (displayName.length < 2 || displayName.length > 150)) {
      throw new BadRequestException({ code: 'INVALID_DISPLAY_NAME' });
    }
    if (addressLine !== undefined && (addressLine.length < 5 || addressLine.length > 500)) {
      throw new BadRequestException({ code: 'INVALID_ADDRESS' });
    }

    if (input.accountType !== undefined && !['learner', 'parent'].includes(input.accountType)) {
      throw new BadRequestException({ code: 'INVALID_ACCOUNT_TYPE' });
    }

    // Authorization preflight precedes the provider; the transaction rechecks before writing.
    if (addressLine !== undefined) {
      const allowed = await this.prisma.public_users.findFirst({ where: { id: userId, role: 'learner' }, select: { id: true, status: true } });
      if (!allowed) throw new NotFoundException('Learner profile not found');
      if (allowed.status !== 'active') throw new ForbiddenException('Account is restricted');
    }
    const geocode = addressLine !== undefined ? await this.here.geocode(addressLine) : null;
    if (addressLine !== undefined && !geocode) {
      throw new BadRequestException({
        code: 'LEARNER_ADDRESS_UNRESOLVED',
        message: 'The study address could not be resolved. Check the street number, street name and area.',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; role: string; status: string }>>`
        SELECT id, role, status FROM public.users
        WHERE id = ${userId}::uuid FOR UPDATE
      `;
      const user = locked[0];
      if (!user || user.role !== 'learner') {
        throw new NotFoundException('Learner profile not found');
      }
      if (user.status !== 'active') {
        throw new ForbiddenException('Account is restricted');
      }

      if (input.studentProfile !== undefined) {
        await assertScopedSession(tx, userId);
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id', ${userId}, true)`;
        try {
          await tx.$executeRaw`SELECT tnm_private.learner_student_profile_replace(
            ${userId}::uuid, ${JSON.stringify(input.studentProfile)}::jsonb)`;
        } catch (error) {
          if (databaseErrorCode(error) === '22023') {
            throw new BadRequestException({
              code: 'INVALID_LEARNER_STUDENT_PROFILE',
              message: 'Check the student declaration, education level and school selection',
            });
          }
          if (databaseErrorCode(error) === '42501') throw new ForbiddenException('Learner profile access denied');
          throw error;
        }
      }

      if (input.accountType !== undefined) {
        const profile = await tx.learner_profiles.updateMany({
          where: { user_id: userId }, data: { account_type: input.accountType },
        });
        if (profile.count !== 1) throw new NotFoundException('Learner profile not found');
      }

      let defaultAddressId: string | undefined;
      if (addressLine !== undefined && geocode) {
        const current = await tx.public_users.findUniqueOrThrow({
          where: { id: userId },
          select: { default_address_id: true },
        });
        const previous = current.default_address_id
          ? await tx.user_addresses.findFirst({
              where: { id: current.default_address_id, user_id: userId },
              select: { address_line: true, latitude: true, longitude: true, updated_at: true },
            })
          : null;
        if (previous?.address_line !== addressLine || String(previous.latitude) !== String(geocode.lat) ||
          String(previous.longitude) !== String(geocode.lng) || !previous.updated_at || previous.updated_at.getTime() < Date.now() - GEO_MAX_AGE_MS) {
          const created = await tx.user_addresses.create({
            data: { user_id: userId, label: 'Home', address_line: addressLine, latitude: geocode.lat, longitude: geocode.lng },
            select: { id: true },
          });
          defaultAddressId = created.id;
        }
      }

      await tx.public_users.update({
        where: { id: userId },
        data: {
          ...(displayName !== undefined ? { display_name: displayName } : {}),
          ...(defaultAddressId !== undefined ? { default_address_id: defaultAddressId } : {}),
        },
        select: { id: true },
      });
    }, { maxWait: 5000, timeout: 10000 });

    return { ...await this.getOwnProfile(userId), ...(geocode ? { geocodingStatus: 'resolved' as const } : {}) };
  }
}
