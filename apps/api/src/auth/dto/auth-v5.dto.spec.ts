import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import {
  AuthContactAddDto,
  AuthCreateAccountDto,
  AuthForgotDto,
  AuthLoginDto,
  AuthPasswordChangeDto,
  AuthPrimaryVerifyDto,
  AuthProofDto,
  AuthProviderStartDto,
  AuthRefreshDto,
  AuthResetDto,
  AuthSignupDto,
} from './auth-v5.dto.js';

const id = '00000000-0000-4000-8000-000000000001';
const valid = <T extends object>(type: new () => T, input: object) =>
  validateSync(plainToInstance(type, input), {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).length === 0;

describe('Auth V5 request contracts', () => {
  it.each([
    { email: 'person@example.test', password: 'legacy', role: 'learner' },
    { phone: '+12025550177', password: 'legacy', role: 'tutor' },
    { email: 'person@example.test', password: 'legacy', role: 'super_admin' },
  ])(
    'accepts exactly one primary identifier and preserves legacy password login',
    (input) => {
      expect(valid(AuthLoginDto, input)).toBe(true);
    },
  );
  it.each([
    { email: 'a@example.test', phone: '+12025550177', password: 'legacy' },
    { password: 'legacy' },
    { email: 'invalid', password: 'legacy' },
    { phone: '0901234567', password: 'legacy' },
    { email: 'a@example.test', password: 'legacy', role: 'owner' },
    { email: 'a@example.test', password: 'legacy', role: null },
    { email: 'a@example.test', password: 'legacy', ownerId: id },
  ])('rejects ambiguous/invalid/mass-assigned login data', (input) => {
    expect(valid(AuthLoginDto, input)).toBe(false);
  });
  it('validates the signup method against its primary identifier and customer role', () => {
    const base = {
      operationId: id,
      role: 'learner',
      password: 'new-password-strong',
    };
    expect(
      valid(AuthSignupDto, {
        ...base,
        method: 'email_password',
        email: 'a@example.test',
      }),
    ).toBe(true);
    expect(
      valid(AuthSignupDto, {
        ...base,
        method: 'phone_password',
        phone: '+12025550177',
      }),
    ).toBe(true);
    for (const extra of [
      { method: 'email_password', phone: '+12025550177' },
      { method: 'phone_password', email: 'a@example.test' },
      { method: 'facebook', email: 'a@example.test' },
      { method: 'email_password', email: 'a@example.test', role: 'admin' },
      {
        method: 'email_password',
        email: 'a@example.test',
        fullName: 'Client legal name',
      },
    ])
      expect(valid(AuthSignupDto, { ...base, ...extra })).toBe(false);
  });
  it('requires exactly one proof, validates opaque native nonce, and rejects caller account ownership', () => {
    expect(
      valid(AuthProofDto, {
        flowId: id,
        otp: '123456',
        flowNonce: 'a'.repeat(43),
      }),
    ).toBe(true);
    expect(valid(AuthProofDto, { flowId: id, code: 'provider-code' })).toBe(
      true,
    );
    for (const proof of [
      {},
      { otp: '123456', code: 'code' },
      { otp: '123456', ownerId: id },
      { otp: '123456', flowNonce: null },
    ])
      expect(valid(AuthProofDto, { flowId: id, ...proof })).toBe(false);
  });
  it('requires a recovery operation id even though a primary verification operation is optional', () => {
    const reset = {
      flowId: id,
      otp: '123456',
      newPassword: 'new-password-strong',
    };
    expect(valid(AuthResetDto, reset)).toBe(false);
    expect(valid(AuthResetDto, { ...reset, operationId: id })).toBe(true);
    expect(valid(AuthPrimaryVerifyDto, { flowId: id, otp: '123456' })).toBe(
      true,
    );
    expect(
      valid(AuthResetDto, {
        ...reset,
        operationId: id,
        recoveryAccessToken: 'a.b.c',
      }),
    ).toBe(false);
  });
  it('applies the new password policy only to newly set passwords', () => {
    for (const newPassword of ['short', 'a'.repeat(129)])
      expect(
        valid(AuthPasswordChangeDto, {
          operationId: id,
          currentPassword: 'legacy',
          newPassword,
        }),
      ).toBe(false);
    expect(
      valid(AuthPasswordChangeDto, {
        operationId: id,
        currentPassword: 'legacy',
        newPassword: 'new-password-strong',
      }),
    ).toBe(true);
  });
  it('rejects Facebook account provisioning and forged grants/primary contact authority', () => {
    expect(
      valid(AuthCreateAccountDto, {
        operationId: id,
        role: 'tutor',
        initialLoginMethod: 'facebook',
      }),
    ).toBe(false);
    expect(
      valid(AuthContactAddDto, {
        operationId: id,
        kind: 'phone',
        value: '+12025550177',
        verified: true,
      }),
    ).toBe(false);
    expect(
      valid(AuthContactAddDto, {
        operationId: id,
        kind: 'email',
        value: 'not-email',
      }),
    ).toBe(false);
    expect(
      valid(AuthContactAddDto, {
        operationId: id,
        kind: 'phone',
        value: 'not-phone',
      }),
    ).toBe(false);
    expect(
      valid(AuthContactAddDto, {
        operationId: id,
        kind: 'email',
        value: 'a@example.test',
      }),
    ).toBe(true);
  });
  it('bounds provider intent/channel and requires a UUID v4 operation for refresh', () => {
    expect(
      valid(AuthProviderStartDto, {
        operationId: id,
        intent: 'login',
        channel: 'native',
      }),
    ).toBe(true);
    expect(
      valid(AuthProviderStartDto, {
        operationId: id,
        intent: 'signup',
        channel: 'other',
      }),
    ).toBe(false);
    expect(valid(AuthRefreshDto, { operationId: id })).toBe(true);
    expect(valid(AuthRefreshDto, { operationId: 'not-uuid' })).toBe(false);
  });
  it('validates recovery role and never accepts secondary/account lookup targets', () => {
    expect(
      valid(AuthForgotDto, { email: 'a@example.test', role: 'learner' }),
    ).toBe(true);
    expect(valid(AuthForgotDto, { phone: '+12025550177', role: 'tutor' })).toBe(
      true,
    );
    expect(
      valid(AuthForgotDto, {
        email: 'a@example.test',
        phone: '+12025550177',
        role: 'learner',
      }),
    ).toBe(false);
    expect(
      valid(AuthForgotDto, {
        email: 'a@example.test',
        role: 'learner',
        accountId: id,
      }),
    ).toBe(false);
  });
});
