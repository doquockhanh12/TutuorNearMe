import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertIdentityVerified } from './identity-verification.policy.js';

@Injectable()
export class IdentityVerificationGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      throw new UnauthorizedException('Unsupported authorization context');
    }
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.auth?.userId;
    const role = request.auth?.role;
    if (!userId || !role) throw new UnauthorizedException('Authentication required');

    let user: { identity_verification_status: string; status: string; role: string } | null;
    try {
      user = await this.prisma.public_users.findUnique({
        where: { id: userId },
        select: { identity_verification_status: true, status: true, role: true },
      });
    } catch {
      throw new ServiceUnavailableException(
        'Identity verification unavailable',
      );
    }

    if (!user) throw new UnauthorizedException('Account not found');
    if (user.status !== 'active')
      throw new ForbiddenException('Account is not active');
    if (user.role !== role) throw new ForbiddenException('Account role changed');
    assertIdentityVerified(user.identity_verification_status);
    return true;
  }
}
