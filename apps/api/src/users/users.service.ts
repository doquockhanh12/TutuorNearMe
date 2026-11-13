
import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';

export interface AuthUserRecord {
  id: string;
  role: string;
  status: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async getOwnProfile(userId: string) {
    const profile = await this.prisma.public_users.findUnique({
      where: { id: userId },
      select: {
        id: true, username: true, full_name: true, display_name: true,
        email: true, phone_e164: true, role: true, status: true, timezone: true,
        default_address_id: true,
        email_verified_at: true, phone_verified_at: true,
        created_at: true, updated_at: true,
        learner_profiles: { select: { account_type: true } },
        user_addresses: { where: { user_id: userId }, select: {
          id: true, label: true, address_line: true,
        }, orderBy: [{ created_at: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!profile) throw new NotFoundException('Profile not found');
    return profile;
  }

  async findAccountByAuthUserId(
    accountId: string,
    authUserId: string,
  ): Promise<AuthUserRecord | null> {
    return this.prisma.public_users.findFirst({
      where: {
        id: accountId,
        auth_user_id: authUserId,
      },
      select: {
        id: true,
        role: true,
        status: true,
      },
    });
  }
}
