
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateTutorProfileDto } from './dto/update-tutor-profile.dto.js';
import type {
  CreateTutorSubjectDto,
  PatchTutorSubjectDto,
} from './dto/tutor-subject.dto.js';

@Injectable()
export class TutorsService {
  constructor(private readonly prisma: PrismaService) {}

  async getOwnProfile(userId: string) {
    const profile = await this.prisma.tutor_profiles.findUnique({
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
          select: { display_name: true },
        },

        tutor_formats: {
          select: { format: true },
          orderBy: { format: 'asc' },
        },

        tutor_subjects: {
          select: {
            subject_id: true,
            fee_per_session_minor: true,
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

    return {
      ...profile,
      availability_revision:
        profile.availability_revision.toString(),
      tutor_subjects: profile.tutor_subjects.map((subject) => ({
        ...subject,
        fee_per_session_minor:
          subject.fee_per_session_minor.toString(),
      })),
    };
  }

  async getOwnAvailability(
    userId: string,
    from: Date,
    to: Date,
  ) {
    const tutor = await this.prisma.tutor_profiles.findUnique({
      where: { user_id: userId },
      select: {
        id: true,
        availability_revision: true,
      },
    });

    if (!tutor) {
      throw new NotFoundException('Tutor profile not found');
    }

    const slots = await this.prisma.tutor_availability_slots.findMany({
      where: {
        tutor_id: tutor.id,
        starts_at: { lt: to },
        ends_at: { gt: from },
      },
      select: {
        id: true,
        starts_at: true,
        ends_at: true,
        status: true,
        session_minutes_snapshot: true,
        invalidated_at: true,
        invalidated_reason: true,
      },
      orderBy: [
        { starts_at: 'asc' },
        { id: 'asc' },
      ],
    });

    return {
      availability_revision:
        tutor.availability_revision.toString(),
      slots,
    };
  }
  
  async updateOwnAvailability(
    userId: string,
    input: {
      expectedRevision: string;
      from: string;
      to: string;
      slots: Array<{
        startsAt: string;
        endsAt: string;
      }>;
    },
  ) {
    const from = new Date(input.from);
    const to = new Date(input.to);
    const now = new Date();

    if (
      !Number.isFinite(from.getTime()) ||
      !Number.isFinite(to.getTime()) ||
      from >= to ||
      to.getTime() - from.getTime() > 31 * 86400000
    ) {
      throw new BadRequestException({
        code: 'INVALID_AVAILABILITY_RANGE',
        message: 'Invalid availability date range',
      });
    }

    if (input.slots.length > 200) {
      throw new BadRequestException({
        code: 'TOO_MANY_AVAILABILITY_SLOTS',
        message: 'Maximum 200 slots per update',
      });
    }

    const expectedRevision = BigInt(input.expectedRevision);

    const requested = input.slots
      .map((slot) => ({
        starts_at: new Date(slot.startsAt),
        ends_at: new Date(slot.endsAt),
      }))
      .sort(
        (a, b) =>
          a.starts_at.getTime() - b.starts_at.getTime(),
      );

    for (let i = 0; i < requested.length; i++) {
      const slot = requested[i];

      if (
        !Number.isFinite(slot.starts_at.getTime()) ||
        !Number.isFinite(slot.ends_at.getTime()) ||
        slot.starts_at < from ||
        slot.ends_at > to ||
        slot.starts_at < now ||
        slot.starts_at >= slot.ends_at
      ) {
        throw new BadRequestException({
          code: 'INVALID_AVAILABILITY_SLOT',
          message: 'Invalid or out-of-range slot',
        });
      }

      if (
        i > 0 &&
        requested[i - 1].ends_at > slot.starts_at
      ) {
        throw new BadRequestException({
          code: 'OVERLAPPING_AVAILABILITY_SLOTS',
          message: 'Submitted availability slots overlap',
        });
      }
    }

    return this.prisma.$transaction(
      async (tx) => {
        // Serialize edits to this tutor's availability.
        // Booking operations must acquire the same lock.
        const locked = await tx.$queryRaw<
          Array<{ id: string }>
        >`
          SELECT id
          FROM public.tutor_profiles
          WHERE user_id = ${userId}::uuid
          FOR UPDATE
        `;

        if (locked.length !== 1) {
          throw new NotFoundException(
            'Tutor profile not found',
          );
        }

        const tutor = await tx.tutor_profiles.findUniqueOrThrow({
          where: { user_id: userId },
          select: {
            id: true,
            session_minutes: true,
            availability_revision: true,
          },
        });

        if (
          tutor.availability_revision !== expectedRevision
        ) {
          throw new ConflictException({
            code: 'AVAILABILITY_REVISION_CONFLICT',
            message: 'Availability changed; reload and retry',
          });
        }

        for (const slot of requested) {
          const durationMs =
            slot.ends_at.getTime() -
            slot.starts_at.getTime();

          if (
            durationMs !== tutor.session_minutes * 60000
          ) {
            throw new BadRequestException({
              code: 'INVALID_SLOT_DURATION',
              message:
                'Slot duration must match tutor session duration',
            });
          }
        }

        const existing = await tx.tutor_availability_slots.findMany({
          where: {
            tutor_id: tutor.id,
            status: 'available',
            starts_at: { lt: to },
            ends_at: { gt: from },
          },
          select: {
            id: true,
            starts_at: true,
            ends_at: true,
          },
        });

        // Prevent changes to availability partly outside
        // the replacement range.
        if (
          existing.some(
            (slot) =>
              slot.starts_at < from ||
              slot.ends_at > to,
          )
        ) {
          throw new ConflictException({
            code: 'AVAILABILITY_BOUNDARY_CONFLICT',
            message:
              'An existing slot crosses the update boundary',
          });
        }

        // Conservative protection of pending requests
        // and active applications in this editing window.
        const dependencies = await tx.$queryRaw<
          Array<{
            has_pending_request: boolean;
            has_application: boolean;
          }>
        >`
          SELECT
            EXISTS (
              SELECT 1
              FROM public.tutoring_requests tr
              JOIN public.request_schedule_slots rss
                ON rss.request_id = tr.id
              WHERE tr.tutor_id = ${tutor.id}::uuid
                AND tr.status = 'pending'
                AND rss.starts_at < ${to}
                AND rss.ends_at > ${from}
            ) AS has_pending_request,
            EXISTS (
              SELECT 1
              FROM public.class_applications ca
              JOIN public.class_post_schedule_slots cps
                ON cps.class_post_id = ca.class_post_id
              WHERE ca.tutor_id = ${tutor.id}::uuid
                AND ca.status IN ('submitted', 'selected')
                AND cps.starts_at < ${to}
                AND cps.ends_at > ${from}
            ) AS has_application
        `;

        if (
          dependencies[0]?.has_pending_request ||
          dependencies[0]?.has_application
        ) {
          throw new ConflictException({
            code: 'AVAILABILITY_HAS_ACTIVE_DEPENDENCIES',
            message:
              'Active requests or applications depend on this schedule',
          });
        }

        // Do not create availability over confirmed lessons.
        const confirmed = await tx.confirmed_schedule_slots.findFirst({
          where: {
            tutor_id: tutor.id,
            status: 'confirmed',
            OR: requested.map((slot) => ({
              starts_at: { lt: slot.ends_at },
              ends_at: { gt: slot.starts_at },
            })),
          },
          select: { id: true },
        });

        if (confirmed) {
          throw new ConflictException({
            code: 'CONFIRMED_SCHEDULE_CONFLICT',
            message: 'A confirmed lesson overlaps the submitted slots',
          });
        }

        // Preserve history: cancel old available slots;
        // never delete confirmed/invalidated history.
        if (existing.length > 0) {
          await tx.tutor_availability_slots.updateMany({
            where: {
              id: { in: existing.map((slot) => slot.id) },
              tutor_id: tutor.id,
              status: 'available',
            },
            data: { status: 'cancelled' },
          });
        }

        if (requested.length > 0) {
          await tx.tutor_availability_slots.createMany({
            data: requested.map((slot) => ({
              tutor_id: tutor.id,
              starts_at: slot.starts_at,
              ends_at: slot.ends_at,
              session_minutes_snapshot:
                tutor.session_minutes,
              status: 'available',
            })),
          });
        }

        // Database trigger increments revision for each
        // availability mutation. Read the final value.
        const updated = await tx.tutor_profiles.findUniqueOrThrow({
          where: { id: tutor.id },
          select: { availability_revision: true },
        });

        const slots = await tx.tutor_availability_slots.findMany({
          where: {
            tutor_id: tutor.id,
            starts_at: { lt: to },
            ends_at: { gt: from },
          },
          select: {
            id: true,
            starts_at: true,
            ends_at: true,
            status: true,
            session_minutes_snapshot: true,
            invalidated_at: true,
            invalidated_reason: true,
          },
          orderBy: [
            { starts_at: 'asc' },
            { id: 'asc' },
          ],
        });

        return {
          availability_revision:
            updated.availability_revision.toString(),
          slots,
        };
      },
      {
        timeout: 10000,
        maxWait: 5000,
      },
    );
  }
  
  async updateOwnProfile(
    userId: string,
    input: UpdateTutorProfileDto,
  ) {
    const addressLine = input.addressLine?.trim();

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
      input.requestedLegalName === undefined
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

    return this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{ id: string }>
        >`
          SELECT id
          FROM public.users
          WHERE id = ${userId}::uuid
          FOR UPDATE
        `;

        if (!locked.length) {
          throw new NotFoundException('User not found');
        }

        const tutor = await tx.tutor_profiles.findUnique({
          where: { user_id: userId },
          select: { id: true },
        });

        if (!tutor) {
          throw new NotFoundException('Tutor profile not found');
        }

        const user = await tx.public_users.findUniqueOrThrow({
          where: { id: userId },
          select: {
            legal_name: true,
            date_of_birth: true,
            identity_verification_status: true,
          },
        });

        const currentDob =
          user.date_of_birth?.toISOString().slice(0, 10) ?? null;

        const isDobChanged =
          input.dateOfBirth !== undefined &&
          input.dateOfBirth !== currentDob;

        const requestedDob =
          isDobChanged &&
          user.identity_verification_status === 'verified'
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

        return {
          dateOfBirth: effectiveDob,
          address,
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
    const fee = this.parseSubjectFee(input.feePerSessionMinor);

    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM public.tutor_profiles
        WHERE user_id = ${userId}::uuid
        FOR UPDATE
      `;

      const tutorId = locked[0]?.id;

      if (!tutorId) {
        throw new NotFoundException('Tutor profile not found');
      }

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

      const created = await tx.tutor_subjects.create({
        data: {
          tutor_id: tutorId,
          subject_id: subject.id,
          fee_per_session_minor: fee,
        },
        select: {
          subject_id: true,
          fee_per_session_minor: true,
          created_at: true,
        },
      });

      return {
        subjectId: created.subject_id,
        subjectName: subject.name,
        feePerSessionMinor:
          created.fee_per_session_minor.toString(),
        createdAt: created.created_at,
      };
    }, {
      maxWait: 5000,
      timeout: 10000,
    });
  }

  async patchOwnSubject(
    userId: string,
    subjectId: string,
    input: PatchTutorSubjectDto,
  ) {
    const fee = this.parseSubjectFee(input.feePerSessionMinor);

    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM public.tutor_profiles
        WHERE user_id = ${userId}::uuid
        FOR UPDATE
      `;

      const tutorId = locked[0]?.id;

      if (!tutorId) {
        throw new NotFoundException('Tutor profile not found');
      }

      const existing = await tx.tutor_subjects.findUnique({
        where: {
          tutor_id_subject_id: {
            tutor_id: tutorId,
            subject_id: subjectId,
          },
        },
        select: {
          subject_id: true,
          fee_per_session_minor: true,
          subjects: {
            select: {
              name: true,
              is_active: true,
            },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException({
          code: 'TUTOR_SUBJECT_NOT_FOUND',
          message: 'Subject is not registered by this tutor',
        });
      }

      if (!existing.subjects.is_active) {
        throw new ConflictException({
          code: 'SUBJECT_INACTIVE',
          message: 'Cannot update an inactive subject',
        });
      }

      if (existing.fee_per_session_minor !== fee) {
        await tx.tutor_subjects.update({
          where: {
            tutor_id_subject_id: {
              tutor_id: tutorId,
              subject_id: subjectId,
            },
          },
          data: {
            fee_per_session_minor: fee,
          },
        });
      }

      return {
        subjectId,
        subjectName: existing.subjects.name,
        feePerSessionMinor: fee.toString(),
      };
    }, {
      maxWait: 5000,
      timeout: 10000,
    });
  }

  async deleteOwnSubject(
    userId: string,
    subjectId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM public.tutor_profiles
        WHERE user_id = ${userId}::uuid
        FOR UPDATE
      `;

      const tutorId = locked[0]?.id;

      if (!tutorId) {
        throw new NotFoundException('Tutor profile not found');
      }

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

  private parseSubjectFee(value: string): bigint {
    if (
      typeof value !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(value)
    ) {
      throw new BadRequestException({
        code: 'INVALID_SUBJECT_FEE',
        message: 'Fee must be a positive integer string',
      });
    }

    const fee = BigInt(value);

    if (fee > 9223372036854775807n) {
      throw new BadRequestException({
        code: 'SUBJECT_FEE_OUT_OF_RANGE',
        message: 'Fee exceeds PostgreSQL BIGINT limit',
      });
    }

    return fee;
  }

}
