// Authorized synthetic attendance fixture identities. Secrets remain in the ignored local manifest.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import dotenv from 'dotenv';
const project = 'gxplhjprdiomwdrmjwge';
if (process.env.TNM_ATTENDANCE_STAGING_GO !== 'yes')
  throw Error('Explicit Staging fixture approval required');
const env = dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)));
assert.equal(
  new URL(env.SUPABASE_URL).origin,
  `https://${project}.supabase.co`,
);
assert.equal(
  decodeURIComponent(new URL(env.DATABASE_URL).username),
  `tnm_backend.${project}`,
);
const run = `attendance-${Date.now()}-${randomUUID().slice(0, 8)}`;
const directory = new URL(
  `../../../artifacts/staging-test/${run}/`,
  import.meta.url,
);
fs.mkdirSync(directory, { recursive: true });
const file = new URL('manifest.local.json', directory);
const fixtures = ['tutor', 'learner', 'admin', 'outsider'].map((role) => ({
  role,
  email: `tnm-${run}-${role}@example.test`,
  password: `${randomBytes(24).toString('base64url')}aA1!`,
  userId: randomUUID(),
  authId: null,
}));
const manifest = { project, run, fixtures };
const save = () =>
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2), { mode: 0o600 });
save();
for (const fixture of fixtures) {
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: fixture.email,
      password: fixture.password,
      email_confirm: true,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw Error(`Synthetic Auth creation failed HTTP ${response.status}`);
  const data = await response.json();
  assert.match(data.id, /^[a-f0-9-]{36}$/);
  fixture.authId = data.id;
  save();
}
console.log(
  JSON.stringify({
    project,
    run,
    identities: fixtures.map(({ role, userId, authId }) => ({
      role,
      userId,
      authId,
    })),
    manifest: file.pathname,
  }),
);
