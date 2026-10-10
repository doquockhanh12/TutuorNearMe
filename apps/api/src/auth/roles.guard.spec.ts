import 'reflect-metadata';

import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { RolesGuard } from './roles.guard.js';
import {
  ROLES_KEY,
  Roles,
  type AppRole,
} from './roles.decorator.js';

class TestController {
  open() {}

  @Roles('admin')
  adminOnly() {}

  @Roles('learner', 'tutor')
  learnerOrTutor() {}

  emptyPolicy() {}
}

// Mô phỏng request NestJS mà không cần HTTP server.
function createContext(
  method: keyof TestController,
  role?: AppRole,
  type: 'http' | 'rpc' = 'http',
): ExecutionContext {
  const request = role
    ? { auth: { role } }
    : {};

  return {
    getHandler: () => TestController.prototype[method],
    getClass: () => TestController,
    getType: () => type,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let guard: RolesGuard;

  beforeEach(() => {
    guard = new RolesGuard(new Reflector());
  });

  it('allows endpoints without role restrictions', () => {
    const context = createContext('open');

    expect(guard.canActivate(context)).toBe(true);
  });

  it('returns 401 when identity is missing', () => {
    const context = createContext('adminOnly');

    expect(() => guard.canActivate(context))
      .toThrow(UnauthorizedException);
  });

  it('allows admin to access admin endpoints', () => {
    const context = createContext('adminOnly', 'admin');

    expect(guard.canActivate(context)).toBe(true);
  });

  it('denies learner access to admin endpoints', () => {
    const context = createContext('adminOnly', 'learner');

    expect(() => guard.canActivate(context))
      .toThrow(ForbiddenException);
  });

  it('allows learner on shared endpoints', () => {
    const context = createContext(
      'learnerOrTutor',
      'learner',
    );

    expect(guard.canActivate(context)).toBe(true);
  });

  it('allows tutor on shared endpoints', () => {
    const context = createContext(
      'learnerOrTutor',
      'tutor',
    );

    expect(guard.canActivate(context)).toBe(true);
  });

  it('denies admin when only learner/tutor are allowed', () => {
    const context = createContext(
      'learnerOrTutor',
      'admin',
    );

    expect(() => guard.canActivate(context))
      .toThrow(ForbiddenException);
  });

  it('rejects an empty role policy', () => {
    // Read the handler from its descriptor, without referencing an unbound method.
    const descriptor = Object.getOwnPropertyDescriptor(
      TestController.prototype,
      'emptyPolicy',
    );
    if (typeof descriptor?.value !== 'function') {
      throw new Error('Missing emptyPolicy test handler');
    }
    Reflect.defineMetadata(ROLES_KEY, [], descriptor.value);

    const context = createContext(
      'emptyPolicy',
      'admin',
    );

    expect(() => guard.canActivate(context))
      .toThrow(ForbiddenException);
  });

  it('rejects unsupported execution contexts', () => {
    const context = createContext(
      'adminOnly',
      'admin',
      'rpc',
    );

    expect(() => guard.canActivate(context))
      .toThrow(UnauthorizedException);
  });
});
