import { HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { dateRange, pagination, pageResult, PageQueryDto } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lockActiveActor } from '../common/active-actor.js';
import type { SavedTutorsQueryDto } from './dto/saved-tutors-query.dto.js';

const discoverable = {
  moderation_status: 'approved',
  users_tutor_profiles_user_idTousers: { role: 'tutor', status: 'active', identity_verification_status: 'verified' },
} satisfies Prisma.tutor_profilesWhereInput;

@Injectable()
export class SavedTutorsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, query: SavedTutorsQueryDto) {
    const rows = await this.prisma.saved_tutors.findMany({
      where: { learner_id: userId, created_at: dateRange(query), tutor_profiles: { is: discoverable }, ...(query.tutorIds ? { tutor_id: { in: query.tutorIds } } : {}) },
      select: { tutor_id: true, created_at: true, tutor_profiles: { select: {
        id: true, public_slug: true, university: true, major: true, experience_months: true,
        users_tutor_profiles_user_idTousers: { select: { display_name: true } },
        tutor_subjects: { select: { subject_id: true, subjects: { select: { name: true } } } },
        tutor_formats: { select: { format: true } },
      } } },
      orderBy: [{ created_at: query.order }, { tutor_id: query.order }], ...pagination(query),
    });
    return pageResult(rows, query);
  }

  async save(userId: string, tutorId: string) {
    try {
      await this.prisma.$transaction(async tx => {
        const owner = await tx.tutor_profiles.findUnique({ where: { id: tutorId }, select: { user_id: true } });
        if (!owner) throw new NotFoundException('Tutor not found');
        for (const participant of [...new Set([userId, owner.user_id])].sort()) {
          if (participant === userId) await lockActiveActor(tx, { userId, role: 'learner' });
          else await tx.$queryRaw`SELECT id FROM public.users WHERE id = ${participant}::uuid FOR UPDATE`;
        }
        await tx.$queryRaw`SELECT id FROM public.tutor_profiles WHERE id = ${tutorId}::uuid FOR UPDATE`;
        if (!await tx.tutor_profiles.findFirst({ where: { id: tutorId, ...discoverable }, select: { id: true } })) {
          throw new NotFoundException('Tutor not found');
        }
        await tx.$executeRaw`INSERT INTO public.saved_tutors (learner_id, tutor_id)
          VALUES (${userId}::uuid, ${tutorId}::uuid) ON CONFLICT (learner_id, tutor_id) DO NOTHING`;
      }, { maxWait: 5000, timeout: 10000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Saved tutor operation unavailable');
    }
  }

  async remove(userId: string, tutorId: string) {
    try {
      await this.prisma.$transaction(async tx => {
        await lockActiveActor(tx, { userId, role: 'learner' });
        await tx.saved_tutors.deleteMany({ where: { learner_id: userId, tutor_id: tutorId } });
      }, { maxWait: 5000, timeout: 10000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Saved tutor operation unavailable');
    }
  }
}
