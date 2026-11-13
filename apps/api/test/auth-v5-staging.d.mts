export const project: 'gxplhjprdiomwdrmjwge';
export interface AuthV5CutoverPatch {
  hook_before_user_created_enabled: true;
  hook_before_user_created_uri: 'pg-functions://postgres/tnm_private/auth_v5_before_user_created';
  security_manual_linking_enabled: true;
  external_google_enabled: true;
  external_facebook_enabled: true;
  uri_allow_list: string;
}
export function cutoverPatch(config: Record<string, unknown>): AuthV5CutoverPatch;
/** Runs an explicitly selected administrative action; wrong projects/actions reject. */
export function main(action: string): Promise<void>;
