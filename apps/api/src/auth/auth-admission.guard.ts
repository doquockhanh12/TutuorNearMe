import { createHmac } from 'node:crypto';
import {
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  getOptionsToken,
  getStorageToken,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { isEmail } from 'class-validator';
import type { Request } from 'express';

export function accountAdmissionKey(
  value: unknown,
  operation: string,
  secret: Buffer,
  kind: 'primary' | 'username' = 'primary',
): string | undefined {
  if (typeof value !== 'string' || value.length > 254) return undefined;
  const identifier = value.trim().toLowerCase();
  const valid = kind === 'username' ? operation === 'login' && /^[^\s@]{1,50}$/u.test(identifier)
    : isEmail(identifier) || /^\+[1-9][0-9]{7,14}$/.test(identifier);
  if (!valid) return undefined;
  return `auth-account:${operation}:${createHmac('sha256', secret)
    .update(`tutornearme.auth-admission.v1\n${kind === 'username' ? 'username\n' : ''}${identifier}`)
    .digest('hex')}`;
}

@Injectable()
export class AuthAdmissionGuard extends ThrottlerGuard {
  private readonly accountSecret: Buffer;
  constructor(
    @Inject(getOptionsToken()) options: ThrottlerModuleOptions,
    @Inject(getStorageToken()) storage: ThrottlerStorage,
    reflector: Reflector,
    config: ConfigService,
  ) {
    super(options, storage, reflector);
    this.accountSecret = Buffer.from(
      config.getOrThrow<string>('CSRF_HMAC_KEY'),
      'base64url',
    );
    if (this.accountSecret.length !== 32)
      throw new Error('Invalid Auth admission HMAC key');
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    // Keep the built-in req.ip tracker (and its IP normalization), never raw forwarding headers.
    // Bootstrap restricts Express trust to the explicitly configured proxy IPs/CIDRs.
    await super.canActivate(context);
    const controller = context.getClass().name;
    const handler = context.getHandler().name;
    const operation =
      controller === 'AuthController' && handler === 'login'
        ? 'login'
        : controller === 'AuthLifecycleController' && handler === 'forgot'
          ? 'recovery'
          : controller === 'AuthController' && handler === 'signup'
            ? 'signup'
            : undefined;
    if (!operation) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const body: unknown = request.body;
    if (!body || typeof body !== 'object') return true;
    const data = body as Record<string, unknown>;
    const key = accountAdmissionKey(data.email ?? data.phone, operation, this.accountSecret) ??
      accountAdmissionKey(data.username, operation, this.accountSecret, 'username');
    if (!key) return true;
    const admission = await this.storageService.increment(
      key,
      60_000,
      5,
      60_000,
      'auth-account',
    );
    if (admission.isBlocked)
      throw new HttpException('Too many authentication requests', 429);
    return true;
  }
}
