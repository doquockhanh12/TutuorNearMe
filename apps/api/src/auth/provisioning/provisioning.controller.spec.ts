import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { HTTP_CODE_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../prisma/prisma.service.js', () => ({ PrismaService: class {} }));
import { ProvisioningController } from './provisioning.controller.js';
import { IS_PROVISIONING_KEY } from './provisioning.decorator.js';
import type { ProvisioningService } from './provisioning.service.js';
import type { ProvisioningRequest } from './provisioning.types.js';

describe('ProvisioningController', () => {
  it('marks only the provisioning controller with authenticated provisioning metadata', () => {
    expect(Reflect.getMetadata(IS_PROVISIONING_KEY, ProvisioningController)).toBe(true);
    expect(Reflect.getMetadata(PATH_METADATA, ProvisioningController)).toBe('auth/register');
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, Object.getOwnPropertyDescriptor(ProvisioningController.prototype, 'registerLearner')!.value)).toBe(200);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, Object.getOwnPropertyDescriptor(ProvisioningController.prototype, 'registerTutor')!.value)).toBe(200);
  });
  it('requires the guard-established provisioning principal for both routes', () => {
    const register = vi.fn();
    const controller = new ProvisioningController({ register } as unknown as ProvisioningService);
    expect(() => controller.registerLearner({ displayName: 'Name' }, {} as ProvisioningRequest)).toThrow(UnauthorizedException);
    expect(() => controller.registerTutor({ displayName: 'Name' }, {} as ProvisioningRequest)).toThrow(UnauthorizedException);
    expect(register).not.toHaveBeenCalled();
  });
  it('fixes each role on the server and passes the established principal', async () => {
    const register = vi.fn().mockResolvedValue({ user: { id: 'user', role: 'learner' }, identityVerificationRequired: true });
    const controller = new ProvisioningController({ register } as unknown as ProvisioningService);
    const request = { provisioningAuth: { authUserId: 'auth-id', sessionId: 'session-id', expiresAt: 1, authTransport: 'bearer', accessToken: 'access' } } as ProvisioningRequest;
    const input = { displayName: 'Name' };
    await controller.registerLearner(input, request);
    await controller.registerTutor(input, request);
    expect(register.mock.calls).toEqual([['learner', input, request.provisioningAuth], ['tutor', input, request.provisioningAuth]]);
  });
});
