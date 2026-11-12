import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { parse } from 'dotenv';
import {
  configureStagingProvider,
  providerPatch,
} from './oauth-staging-management.mjs';
const root = fileURLToPath(new URL('../../../', import.meta.url));
export function facebookCredential(env) {
  providerPatch(
    'facebook',
    { clientId: env.FACEBOOK_APP_ID, secret: env.FACEBOOK_APP_SECRET },
    env.SUPABASE_URL,
  );
  return { clientId: env.FACEBOOK_APP_ID, secret: env.FACEBOOK_APP_SECRET };
}
async function main() {
  const args = process.argv.slice(2);
  if (
    args.some((arg) => !['--apply', '--credentials-only'].includes(arg)) ||
    (args.includes('--apply') && !args.includes('--credentials-only'))
  ) {
    console.error(
      'Usage: node test/configure-facebook-staging.mjs [--apply --credentials-only]',
    );
    process.exitCode = 1;
    return;
  }
  try {
    const env = parse(await readFile(path.join(root, 'apps/api/.env')));
    console.log(
      JSON.stringify(
        await configureStagingProvider({
          provider: 'facebook',
          credential: facebookCredential(env),
          supabaseUrl: env.SUPABASE_URL,
          managementToken: process.env.SUPABASE_ACCESS_TOKEN,
          apply: args.includes('--apply'),
        }),
      ),
    );
  } catch (error) {
    const safe = new Set([
      'PROJECT_MISMATCH',
      'PROVIDER_CREDENTIALS_INVALID',
      'MANAGEMENT_AUTH_REQUIRED',
      'MANAGEMENT_API_UNAVAILABLE',
      'MANAGEMENT_OPERATION_UNCONFIRMED',
      'MANAGEMENT_RESPONSE_INVALID',
      'UNRELATED_AUTH_CONFIG_CHANGED',
      'PROVIDER_READBACK_FAILED',
      'PROVIDER_SECRET_READBACK_UNCONFIRMED',
    ]);
    console.error(
      `BLOCKED: ${safe.has(error?.message) ? error.message : 'FACEBOOK_CONFIGURATION_FAILED'}. Secret withheld.`,
    );
    process.exitCode = 2;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  await main();
