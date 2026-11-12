import { createHash } from 'node:crypto';
const project = 'gxplhjprdiomwdrmjwge';
const allowedProviders = new Set(['google', 'facebook']);
const safeError = (code) => new Error(code);
export function providerPatch(provider, credential, supabaseUrl) {
  const origin = new URL(supabaseUrl);
  if (
    origin.origin !== `https://${project}.supabase.co` ||
    origin.href !== `${origin.origin}/`
  )
    throw safeError('PROJECT_MISMATCH');
  if (!allowedProviders.has(provider)) throw safeError('INVALID_PROVIDER');
  const id = credential?.clientId,
    secret = credential?.secret;
  const idPattern =
    provider === 'google'
      ? /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/
      : /^[1-9][0-9]{5,30}$/;
  if (
    typeof id !== 'string' ||
    !idPattern.test(id) ||
    typeof secret !== 'string' ||
    secret.length < 20 ||
    secret.length > 1024 ||
    /[\r\n]/.test(secret) ||
    (provider === 'facebook' && !/^[a-fA-F0-9]{32}$/.test(secret))
  )
    throw safeError('PROVIDER_CREDENTIALS_INVALID');
  return {
    [`external_${provider}_enabled`]: false,
    [`external_${provider}_client_id`]: id,
    [`external_${provider}_secret`]: secret,
  };
}
async function request(endpoint, token, init = {}) {
  let response;
  try {
    response = await fetch(
      `https://api.supabase.com/v1/projects/${project}${endpoint}`,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      },
    );
  } catch {
    throw safeError('MANAGEMENT_API_UNAVAILABLE');
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw safeError(
      [401, 403].includes(response.status)
        ? 'MANAGEMENT_AUTH_REQUIRED'
        : 'MANAGEMENT_OPERATION_UNCONFIRMED',
    );
  }
  const reader = response.body?.getReader();
  if (!reader) throw safeError('MANAGEMENT_RESPONSE_INVALID');
  let size = 0;
  const parts = [];
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 262144) {
        await reader.cancel();
        throw safeError('MANAGEMENT_RESPONSE_INVALID');
      }
      parts.push(chunk.value);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    throw safeError('MANAGEMENT_RESPONSE_INVALID');
  } finally {
    reader.releaseLock();
  }
}
/** Config values stay in memory. Only this function's redacted summary may be logged. */
export async function configureStagingProvider({
  provider,
  credential,
  supabaseUrl,
  managementToken,
  apply = false,
}) {
  const patch = providerPatch(provider, credential, supabaseUrl);
  if (
    typeof managementToken !== 'string' ||
    !managementToken ||
    /[\r\n]/.test(managementToken)
  )
    throw safeError('MANAGEMENT_AUTH_REQUIRED');
  const metadata = await request('', managementToken);
  if (metadata?.id !== project && metadata?.ref !== project)
    throw safeError('PROJECT_MISMATCH');
  const before = await request('/config/auth', managementToken);
  if (!before || typeof before !== 'object' || Array.isArray(before))
    throw safeError('MANAGEMENT_RESPONSE_INVALID');
  const summary = {
    project,
    provider,
    enabled: false,
    mode: apply ? 'credentials_saved' : 'preview',
    fields: Object.keys(patch),
  };
  if (!apply) return summary;
  await request('/config/auth', managementToken, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  const after = await request('/config/auth', managementToken);
  const changedKeys = new Set(Object.keys(patch));
  for (const key of Object.keys(before)) {
    if (
      !changedKeys.has(key) &&
      JSON.stringify(before[key]) !== JSON.stringify(after?.[key])
    )
      throw safeError('UNRELATED_AUTH_CONFIG_CHANGED');
  }
  if (
    after?.[`external_${provider}_client_id`] !== credential.clientId ||
    after?.[`external_${provider}_enabled`] !== false
  )
    throw safeError('PROVIDER_READBACK_FAILED');
  const returnedSecret = after?.[`external_${provider}_secret`];
  const secretMatches = returnedSecret === credential.secret;
  const secretDigestMatches =
    typeof returnedSecret === 'string' &&
    returnedSecret ===
      createHash('sha256').update(credential.secret).digest('hex');
  const masked =
    typeof returnedSecret === 'string' &&
    /^(?:\*{4,}|<redacted>|\[REDACTED\])$/.test(returnedSecret);
  if (typeof returnedSecret !== 'string' || !returnedSecret)
    throw safeError('PROVIDER_SECRET_READBACK_UNCONFIRMED');
  const secretReadback = secretMatches
    ? 'matched'
    : secretDigestMatches
      ? 'sha256_matched'
      : masked
        ? 'masked'
        : 'opaque_unverified';
  return {
    ...summary,
    mode:
      secretReadback === 'opaque_unverified'
        ? 'credentials_write_accepted'
        : summary.mode,
    clientIdVerified: true,
    secretReadback,
    secretValueVerified: secretMatches || secretDigestMatches,
    unrelatedConfigUnchanged: true,
  };
}
