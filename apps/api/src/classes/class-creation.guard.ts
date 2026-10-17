import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard.js';
import { IdentityVerificationGuard } from '../authorization/identity-verification.guard.js';

@Injectable()
export class ClassCreationGuard implements CanActivate {
  constructor(private readonly identity: IdentityVerificationGuard) {}
  canActivate(context: ExecutionContext) {
    const request=context.switchToHttp().getRequest<AuthenticatedRequest>();
    const body:unknown=request.body;
    // Draft preparation is the only creation path allowed before identity verification.
    // DTO validation and the transaction still recheck the active owner and draft status.
    if(request.auth?.role==='tutor' && body!==null && typeof body==='object'
      && 'status' in body && body.status==='draft')return true;
    return this.identity.canActivate(context);
  }
}
