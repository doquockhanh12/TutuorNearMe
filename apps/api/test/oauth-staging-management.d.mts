export interface ProviderCredential {
  clientId: string;
  secret: string;
}
export interface GoogleProviderPatch {
  external_google_enabled: false;
  external_google_client_id: string;
  external_google_secret: string;
}
export interface FacebookProviderPatch {
  external_facebook_enabled: false;
  external_facebook_client_id: string;
  external_facebook_secret: string;
}
/** Inputs are validated at runtime, including deliberately unsupported provider names. */
export function providerPatch(provider: 'google', credential: unknown, supabaseUrl: string): GoogleProviderPatch;
export function providerPatch(provider: 'facebook', credential: unknown, supabaseUrl: string): FacebookProviderPatch;
export function providerPatch(provider: string, credential: unknown, supabaseUrl: string): GoogleProviderPatch | FacebookProviderPatch;

export interface ProviderConfigurationSummary {
  project: 'gxplhjprdiomwdrmjwge';
  provider: 'google' | 'facebook';
  enabled: false;
  mode: 'preview' | 'credentials_saved' | 'credentials_write_accepted';
  fields: string[];
  clientIdVerified?: true;
  secretReadback?: 'matched' | 'sha256_matched' | 'masked' | 'opaque_unverified';
  secretValueVerified?: boolean;
  unrelatedConfigUnchanged?: true;
}
export function configureStagingProvider(options: {
  provider: string;
  credential: ProviderCredential;
  supabaseUrl: string;
  managementToken?: string;
  apply?: boolean;
}): Promise<ProviderConfigurationSummary>;
