export interface GoogleWebCredential {
  client_id: string;
  client_secret: string;
  /** The validator requires an array containing the pinned callback, without coercing its other elements. */
  redirect_uris: unknown[];
  [key: string]: unknown;
}
export function validateGoogleWebCredential(file: unknown, supabaseUrl: string): GoogleWebCredential;
