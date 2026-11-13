import { SetMetadata } from '@nestjs/common';
export const NATIVE_AUTH_KEY = 'tnm.native-auth-route';
export const NativeAuth = () => SetMetadata(NATIVE_AUTH_KEY, true);
export const OPTIONAL_LINK_AUTH_KEY = 'tnm.oauth-link-auth';
export const OptionalLinkAuth = () => SetMetadata(OPTIONAL_LINK_AUTH_KEY, true);
