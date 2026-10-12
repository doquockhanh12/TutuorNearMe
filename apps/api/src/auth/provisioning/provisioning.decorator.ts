import { SetMetadata } from '@nestjs/common';

export const IS_PROVISIONING_KEY = 'auth:provisioning';
export const Provisioning = () => SetMetadata(IS_PROVISIONING_KEY, true);
