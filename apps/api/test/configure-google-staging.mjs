import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { parse } from 'dotenv';
import {
  configureStagingProvider,
  providerPatch,
} from './oauth-staging-management.mjs';

const project = 'gxplhjprdiomwdrmjwge';
const root = fileURLToPath(new URL('../../../', import.meta.url));
export function validateGoogleWebCredential(file, supabaseUrl) {
  const web = file?.web;
  if (
    !web ||
    !Array.isArray(web.redirect_uris) ||
    !web.redirect_uris.includes(
      `https://${project}.supabase.co/auth/v1/callback`,
    )
  )
    throw new Error('INVALID_GOOGLE_WEB_CREDENTIAL');
  providerPatch(
    'google',
    { clientId: web.client_id, secret: web.client_secret },
    supabaseUrl,
  );
  return web;
}
async function main() {
  const args = process.argv.slice(2),
    credentialPath = args.find((arg) => !arg.startsWith('--'));
  if (
    !credentialPath ||
    args.filter((arg) => !arg.startsWith('--')).length !== 1 ||
    args.some(
      (arg) =>
        arg.startsWith('--') &&
        !['--apply', '--credentials-only'].includes(arg),
    )
  ) {
    console.error(
      'Usage: node test/configure-google-staging.mjs <local-client-json> [--apply --credentials-only]',
    );
    process.exitCode = 1;
    return;
  }
  try {
    if (args.includes('--apply') && !args.includes('--credentials-only'))
      throw new Error('AUTH_V5_CUTOVER_REQUIRED');
    const env = parse(await readFile(path.join(root, 'apps/api/.env')));
    const web = validateGoogleWebCredential(
      JSON.parse(await readFile(path.resolve(credentialPath), 'utf8')),
      env.SUPABASE_URL,
    );
    const summary = await configureStagingProvider({
      provider: 'google',
      credential: { clientId: web.client_id, secret: web.client_secret },
      supabaseUrl: env.SUPABASE_URL,
      managementToken: process.env.SUPABASE_ACCESS_TOKEN,
      apply: args.includes('--apply'),
    });
    console.log(JSON.stringify(summary));
  } catch (error) {
    const safe = new Set([
      'PROJECT_MISMATCH',
      'INVALID_GOOGLE_WEB_CREDENTIAL',
      'PROVIDER_CREDENTIALS_INVALID',
      'AUTH_V5_CUTOVER_REQUIRED',
      'MANAGEMENT_AUTH_REQUIRED',
      'MANAGEMENT_API_UNAVAILABLE',
      'MANAGEMENT_OPERATION_UNCONFIRMED',
      'MANAGEMENT_RESPONSE_INVALID',
      'UNRELATED_AUTH_CONFIG_CHANGED',
      'PROVIDER_READBACK_FAILED',
      'PROVIDER_SECRET_READBACK_UNCONFIRMED',
    ]);
    console.error(
      `BLOCKED: ${safe.has(error?.message) ? error.message : 'GOOGLE_CONFIGURATION_FAILED'}. Secret withheld.`,
    );
    process.exitCode = 2;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  await main();
