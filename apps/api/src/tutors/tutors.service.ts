
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { lockScopedSession } from '../auth/auth-scope.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { HereLocationService } from '../common/here-location.service.js';
import type { UpdateTutorProfileDto } from './dto/update-tutor-profile.dto.js';
import type {
  CreateTutorSubjectDto,
  PatchTutorSubjectDto,
} from './dto/tutor-subject.dto.js';
import { readTutorOccupation, updateTutorOccupation } from './tutor-occupation.js';
import { readTutorSchoolWorkplaces, updateTutorSchoolWorkplaces } from './tutor-school-workplaces.js';

@Injectable()
export class TutorsService {
  constructor(private readonly prisma: PrismaService, private readonly here: HereLocationService) {}

  private async lockOwnTutor(tx: Prisma.TransactionClient, userId: string) {
    const users = await tx.$queryRaw<Array<{ role: string; status: string }>>`
      SELECT role, status FROM public.users WHERE id = ${userId}::uuid FOR UPDATE
    `;
    if (users[0]?.role !== 'tutor') throw new NotFoundException('Tutor profile not found');
    if (users[0].status !== 'active') throw new ForbiddenException('Account must be active');
    const tutors = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM public.tutor_profiles WHERE user_id = ${userId}::uuid FOR UPDATE
    `;
    if (!tutors[0]) throw new NotFoundException('Tutor profile not found');
    return tutors[0].id;
  }

  async getOwnProfile(userId: string) {
    return this.prisma.$transaction(async tx => {
      await lockScopedSession(tx, userId);
      return this.readOwnProfile(tx, userId);
    }, { isolationLevel: 'RepeatableRead', maxWait: 2000, timeout: 10000 });
  }

  private async readOwnProfile(tx: Prisma.TransactionClient, userId: string) {
    const profile = await tx.tutor_profiles.findUnique({
      where: { user_id: userId },
      select: {
        id: true,
        user_id: true,
        public_slug: true,
        university: true,
        major: true,
        bio: true,
        teaching_approach: true,
        experience_months: true,
        currency: true,
        session_minutes: true,
        availability_revision: true,
        moderation_status: true,
        submitted_at: true,
        approved_at: true,
        rejected_at: true,
        rejection_reason: true,
        created_at: true,
        updated_at: true,
        base_address_id: true,
        max_travel_distance_meters: true,

        user_addresses: {
          where: { user_id: userId },
          select: {
            id: true,
            label: true,
            address_line: true,
          },
        },

        users_tutor_profiles_user_idTousers: {
          select: { display_name: true, legal_name: true, identity_verification_status: true },
        },

        tutor_formats: {
          select: { format: true },
          orderBy: { format: 'asc' },
        },

        tutor_subjects: {
          select: {
            subject_id: true,
            subjects: {
              select: { name: true },
            },
          },
          orderBy: { subject_id: 'asc' },
        },

        tutor_levels: {
          select: {
            education_level_id: true,
            education_levels: {
              select: { name: true },
            },
          },
          orderBy: { education_level_id: 'asc' },
        },
      },
    });

    if (!profile) {
      throw new NotFoundException('Tutor profile not found');
    }

    const { users_tutor_profiles_user_idTousers: account, ...ownProfile } = profile;
    return {
      ...ownProfile,
      users_tutor_profiles_user_idTousers: account ? { display_name: account.display_name } : account,
      tutorLegalName: account?.identity_verification_status === 'verified' ? account.legal_name : null,
      occupation: await readTutorOccupation(tx, userId, profile.id),
      currentSchoolWorkplaces: await readTutorSchoolWorkplaces(tx, userId, profile.id),
      availability_revision:
        profile.availability_revision.toString(),
    };
  }

  async getOwnAvailability(_userId: string, _from: Date, _to: Date) {
    throw new GoneException({ code: 'GLOBAL_AVAILABILITY_REMOVED', message: 'Configure each offering schedule independently' });
  }

  async updateOwnAvailability(_userId: string, _input: {
    expectedRevision: string; from: string; to: string;
    slots: Array<{ startsAt: string; endsAt: string }>;
  }) {
    throw new GoneException({ code: 'GLOBAL_AVAILABILITY_REMOVED', message: 'Configure each offering schedule independently' });
  }

  async updateOwnProfile(
    userId: string,
    input: UpdateTutorProfileDto,
  ) {
    const displayName = input.displayName?.trim();
    if (input.displayName !== undefined && (!displayName || displayName.length < 2)) {
      throw new BadRequestException('Display name must contain at least 2 characters');
    }
    const profileData = {
      ...(input.bio !== undefined ? { bio: input.bio } : {}),
      ...(input.university !== undefined ? { university: input.university } : {}),
      ...(input.major !== undefined ? { major: input.major } : {}),
      ...(input.teachingApproach !== undefined ? { teaching_approach: input.teachingApproach } : {}),
      ...(input.sessionMinutes !== undefined ? { session_minutes: input.sessionMinutes } : {}),
      ...(input.experienceMonths !== undefined ? { experience_months: input.experienceMonths } : {}),
      ...(input.maxTravelDistanceMeters !== undefined ? { max_travel_distance_meters: input.maxTravelDistanceMeters } : {}),
    };
    const addressLine = input.addressLine?.normalize('NFKC').replace(/\s+/gu, ' ').trim();

    const requestedLegalName = input.requestedLegalName
      ?.replace(/\s+/g, ' ')
      .trim();

    const correctionReason = input.correctionReason?.trim();

    if (
      input.addressLine !== undefined &&
      (!addressLine || addressLine.length < 5)
    ) {
      throw new BadRequestException({
        code: 'INVALID_TUTOR_ADDRESS',
        message: 'Address must contain at least 5 characters',
      });
    }

    if (
      input.requestedLegalName !== undefined &&
      (!requestedLegalName || requestedLegalName.length < 2)
    ) {
      throw new BadRequestException({
        code: 'INVALID_REQUESTED_LEGAL_NAME',
        message: 'Invalid legal name correction',
      });
    }

    if (
      input.correctionReason !== undefined &&
      (!correctionReason || correctionReason.length < 10)
    ) {
      throw new BadRequestException({
        code: 'INVALID_CORRECTION_REASON',
        message: 'Correction reason must contain at least 10 characters',
      });
    }

    if (
      input.dateOfBirth === undefined &&
      input.addressLine === undefined &&
      input.requestedLegalName === undefined &&
      input.displayName === undefined &&
      input.formats === undefined &&
      input.educationLevelIds === undefined &&
      input.occupation === undefined &&
      input.currentSchoolWorkplaceIds === undefined &&
      Object.keys(profileData).length === 0
    ) {
      throw new BadRequestException({
        code: 'EMPTY_PROFILE_UPDATE',
        message: 'At least one profile field must be supplied',
      });
    }

    let dobDate: Date | undefined;

    if (input.dateOfBirth !== undefined) {
      dobDate = new Date(`${input.dateOfBirth}T00:00:00.000Z`);

      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth) ||
        !Number.isFinite(dobDate.getTime()) ||
        dobDate.toISOString().slice(0, 10) !== input.dateOfBirth ||
        input.dateOfBirth >= new Date().toISOString().slice(0, 10)
      ) {
        throw new BadRequestException({
          code: 'INVALID_DATE_OF_BIRTH',
          message: 'Invalid date of birth',
        });
      }
    }

    if (addressLine !== undefined && !await this.prisma.tutor_profiles.findFirst({ where: { user_id: userId, users_tutor_profiles_user_idTousers: { role: 'tutor', status: 'active' } }, select: { id: true } })) throw new ForbiddenException('Account is restricted');
    const geocode = addressLine !== undefined ? await this.here.geocode(addressLine) : null;
    return this.prisma.$transaction(
      async (tx) => {
        const tutorId = await this.lockOwnTutor(tx, userId);
        const tutor = await tx.tutor_profiles.findUniqueOrThrow({
          where: { id: tutorId }, select: { id: true },
        });
        if (input.educationLevelIds !== undefined) {
          for (const levelId of [...input.educationLevelIds].sort()) {
            const rows = await tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM public.education_levels
              WHERE id = ${levelId}::uuid AND is_active
            `;
            if (!rows[0]) throw new BadRequestException({
              code: 'EDUCATION_LEVEL_NOT_AVAILABLE',
              message: 'Education level does not exist or is inactive',
            });
          }
        }
        const user = await tx.public_users.findUniqueOrThrow({
          where: { id: userId },
          select: {
            status: true,
            legal_name: true,
            date_of_birth: true,
            identity_verification_status: true,
          },
        });

        if (user.status !== 'active') {
          throw new ForbiddenException('Account must be active');
        }

        const currentDob =
          user.date_of_birth?.toISOString().slice(0, 10) ?? null;

        const isDobChanged =
          input.dateOfBirth !== undefined &&
          input.dateOfBirth !== currentDob;

        const recognizedDob = isDobChanged
          ? await tx.user_identity_documents.findFirst({
              where: { user_id: userId, extracted_date_of_birth: { not: null } },
              select: { id: true },
            })
          : null;
        const requestedDob =
          isDobChanged &&
          (user.identity_verification_status === 'verified' || recognizedDob !== null)
            ? input.dateOfBirth ?? null
            : null;

        if (
          requestedLegalName !== undefined &&
          requestedLegalName === user.legal_name
        ) {
          throw new BadRequestException({
            code: 'LEGAL_NAME_UNCHANGED',
            message: 'Requested legal name is unchanged',
          });
        }

        const needsCorrection =
          requestedLegalName !== undefined ||
          requestedDob !== null;

        if (needsCorrection) {
          if (!correctionReason || correctionReason.length < 10) {
            throw new BadRequestException({
              code: 'CORRECTION_REASON_REQUIRED',
              message:
                'Explain the document recognition/correction error',
            });
          }

          const evidence =
            await tx.user_identity_documents.findFirst({
              where: { user_id: userId },
              select: { id: true },
            });

          if (!evidence) {
            throw new ConflictException({
              code: 'IDENTITY_DOCUMENT_REQUIRED',
              message:
                'Submit identity evidence before requesting correction',
            });
          }

          const existingRequest = await tx.$queryRaw<
            Array<{ id: string }>
          >`
            SELECT id
            FROM public.user_identity_correction_requests
            WHERE user_id = ${userId}::uuid
              AND status = 'pending'
            LIMIT 1
          `;

          if (existingRequest.length) {
            throw new ConflictException({
              code: 'IDENTITY_CORRECTION_ALREADY_PENDING',
              message: 'A correction request is already pending',
            });
          }
        } else if (correctionReason !== undefined) {
          throw new BadRequestException({
            code: 'CORRECTION_WITHOUT_CHANGE',
            message:
              'correctionReason requires an identity correction',
          });
        }

        let effectiveDob = currentDob;

        if (
          isDobChanged &&
          requestedDob === null &&
          dobDate
        ) {
          const updatedUser = await tx.public_users.update({
            where: { id: userId },
            data: { date_of_birth: dobDate },
            select: { date_of_birth: true },
          });

          effectiveDob =
            updatedUser.date_of_birth
              ?.toISOString()
              .slice(0, 10) ?? null;
        }

        let address: {
          id: string;
          addressLine: string;
        } | null = null;

        if (addressLine !== undefined) {
          const created = await tx.user_addresses.create({
            data: {
              user_id: userId,
              label: 'Home',
              address_line: addressLine,
              latitude: geocode?.lat ?? null,
              longitude: geocode?.lng ?? null,
            },
            select: {
              id: true,
              address_line: true,
            },
          });

          await tx.tutor_profiles.update({
            where: { id: tutor.id },
            data: { base_address_id: created.id },
          });

          await tx.public_users.update({
            where: { id: userId },
            data: { default_address_id: created.id },
            select: { id: true },
          });

          address = {
            id: created.id,
            addressLine: created.address_line,
          };
        }

        let identityCorrection: {
          id: string;
          status: string;
        } | null = null;

        if (needsCorrection) {
          const [inserted] = await tx.$queryRaw<
            Array<{ id: string; status: string }>
          >`
            INSERT INTO public.user_identity_correction_requests
              (
                user_id,
                requested_legal_name,
                requested_date_of_birth,
                reason
              )
            VALUES (
              ${userId}::uuid,
              ${requestedLegalName ?? null}::varchar,
              ${requestedDob}::date,
              ${correctionReason!}
            )
            RETURNING id, status
          `;

          identityCorrection = {
            id: inserted.id,
            status: inserted.status,
          };
        }

        if (Object.keys(profileData).length) {
          await tx.tutor_profiles.update({ where: { id: tutor.id }, data: profileData });
        }
        if (input.formats !== undefined) {
          await tx.tutor_formats.deleteMany({ where: { tutor_id: tutor.id } });
          for (const format of input.formats) await tx.$executeRaw`
            INSERT INTO public.tutor_formats (tutor_id, format) VALUES (${tutor.id}::uuid, ${format})
          `;
        }
        if (input.educationLevelIds !== undefined) {
          await tx.tutor_levels.deleteMany({ where: { tutor_id: tutor.id } });
          for (const levelId of input.educationLevelIds) await tx.$executeRaw`
            INSERT INTO public.tutor_levels (tutor_id, education_level_id) VALUES (${tutor.id}::uuid, ${levelId}::uuid)
          `;
        }
        if (displayName !== undefined) {
          await tx.public_users.update({ where: { id: userId }, data: { display_name: displayName }, select: { id: true } });
        }
        const currentSchoolWorkplaces = input.currentSchoolWorkplaceIds === undefined ? undefined
          : await updateTutorSchoolWorkplaces(tx, userId, tutor.id, input.currentSchoolWorkplaceIds, input.occupation?.schoolId);
        const occupation = input.occupation === undefined ? undefined
          : await updateTutorOccupation(tx, userId, tutor.id, input.occupation);

        return {
          ...(displayName !== undefined ? { displayName } : {}),
          ...profileData,
          ...(input.formats !== undefined ? { formats: input.formats } : {}),
          ...(input.educationLevelIds !== undefined ? { educationLevelIds: input.educationLevelIds } : {}),
          ...(currentSchoolWorkplaces !== undefined ? { currentSchoolWorkplaces } : {}),
          ...(occupation !== undefined ? { occupation } : {}),
          dateOfBirth: effectiveDob,
          address,
          ...(addressLine !== undefined ? { geocodingStatus: geocode ? 'resolved' : 'unresolved' } : {}),
          identityCorrection,
        };
      },
      {
        maxWait: 5000,
        timeout: 10000,
      },
    );
  }

  async createOwnSubject(
    userId: string,
    input: CreateTutorSubjectDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const tutorId = await this.lockOwnTutor(tx, userId);

      const subject = await tx.subjects.findFirst({
        where: {
          id: input.subjectId,
          is_active: true,
        },
        select: {
          id: true,
          name: true,
        },
      });

      if (!subject) {
        throw new BadRequestException({
          code: 'SUBJECT_NOT_AVAILABLE',
          message: 'Subject does not exist or is inactive',
        });
      }

      const existing = await tx.tutor_subjects.findUnique({
        where: {
          tutor_id_subject_id: {
            tutor_id: tutorId,
            subject_id: subject.id,
          },
        },
        select: { subject_id: true },
      });

      if (existing) {
        throw new ConflictException({
          code: 'TUTOR_SUBJECT_ALREADY_EXISTS',
          message: 'Tutor already teaches this subject',
        });
      }

      const total = await tx.tutor_subjects.count({
        where: { tutor_id: tutorId },
      });

      if (total >= 30) {
        throw new BadRequestException({
          code: 'TUTOR_SUBJECT_LIMIT_REACHED',
          message: 'Maximum 30 subjects are allowed',
        });
      }

      const rows = await tx.$queryRaw<Array<{ subject_id: string; created_at: Date }>>`
        INSERT INTO public.tutor_subjects (tutor_id, subject_id)
        VALUES (${tutorId}::uuid, ${subject.id}::uuid)
        RETURNING subject_id, created_at
      `;
      return {
        subjectId: rows[0].subject_id,
        subjectName: subject.name,
        createdAt: rows[0].created_at,
      };
    }, {
      maxWait: 5000,
      timeout: 10000,
    });
  }

  async patchOwnSubject(userId: string, subjectId: string, _input: PatchTutorSubjectDto) {
    const tutor = await this.prisma.tutor_profiles.findUnique({
      where: { user_id: userId }, select: { id: true },
    });
    if (!tutor) throw new NotFoundException('Tutor profile not found');
    const subject = await this.prisma.tutor_subjects.findUnique({
      where: { tutor_id_subject_id: { tutor_id: tutor.id, subject_id: subjectId } },
      select: { subject_id: true, subjects: { select: { name: true } } },
    });
    if (!subject) throw new NotFoundException('Subject is not registered by this tutor');
    throw new BadRequestException({
      code: 'EMPTY_TUTOR_SUBJECT_UPDATE',
      message: 'Tutor subject registrations have no editable fields; configure fee and duration on an offering',
    });
  }

  async deleteOwnSubject(
    userId: string,
    subjectId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const tutorId = await this.lockOwnTutor(tx, userId);

      const deleted = await tx.tutor_subjects.deleteMany({
        where: {
          tutor_id: tutorId,
          subject_id: subjectId,
        },
      });

      if (deleted.count === 0) {
        throw new NotFoundException({
          code: 'TUTOR_SUBJECT_NOT_FOUND',
          message: 'Subject is not registered by this tutor',
        });
      }
    }, {
      maxWait: 5000,
      timeout: 10000,
    });
  }

}
