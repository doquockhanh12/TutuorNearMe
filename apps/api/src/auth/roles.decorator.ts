import { SetMetadata } from '@nestjs/common';

export type AppRole = 'learner' | 'tutor' | 'admin' | 'super_admin';

export const ROLES_KEY = 'auth:roles';

export const Roles = (...roles: [AppRole, ...AppRole[]]) =>
  SetMetadata(ROLES_KEY, roles);