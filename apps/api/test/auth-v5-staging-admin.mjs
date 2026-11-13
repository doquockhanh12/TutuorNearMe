import fs from 'node:fs';
import path from 'node:path';
import { createDecipheriv, randomBytes } from 'node:crypto';
import { parse } from 'dotenv';

/** Real Super Admin HTTP authorization; the backup is used only to identify the existing login. */
export async function verifyAdminCreation({
  root,
  artifact,
  project,
  state,
  persist,
  call,
  check,
}) {
  const secretFile = path.join(root, 'apps/api/.env.staging.super-admin.local');
  const password =
    process.env.AUTH_STAGING_SUPER_ADMIN_PASSWORD ||
    (fs.existsSync(secretFile)
      ? parse(fs.readFileSync(secretFile)).AUTH_STAGING_SUPER_ADMIN_PASSWORD
      : undefined);
  if (!password) throw Error('SUPER_ADMIN_CREDENTIAL_REQUIRED');
  const pointer = JSON.parse(
    fs.readFileSync(path.join(artifact, 'cutover.local.json')),
  );
  const backup = JSON.parse(fs.readFileSync(pointer.file));
  if (pointer.project !== project || backup.project !== project)
    throw Error('STAGING_BACKUP_REQUIRED');
  const key = Buffer.from(
    JSON.parse(fs.readFileSync(pointer.keyFile)).key,
    'base64url',
  );
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(backup.iv, 'base64url'),
  );
  decipher.setAAD(Buffer.from(project));
  decipher.setAuthTag(Buffer.from(backup.tag, 'base64url'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(backup.data, 'base64url')),
    decipher.final(),
  ]);
  key.fill(0);
  let email;
  try {
    const accounts = JSON.parse(
      plain.toString('utf8'),
    ).snapshot.accounts.filter(
      (a) => a.role === 'super_admin' && a.status === 'active',
    );
    if (accounts.length !== 1 || !accounts[0].email)
      throw Error('SUPER_ADMIN_IDENTITY_UNCONFIRMED');
    email = accounts[0].email;
  } finally {
    plain.fill(0);
  }
  let superAdmin, admin;
  try {
    superAdmin = check(
      'super-admin-login',
      await call('POST', '/auth/login', {
        email,
        password,
        role: 'super_admin',
      }),
      200,
      (b) => b.user?.role === 'super_admin',
    );
    check(
      'super-admin-directory',
      await call(
        'GET',
        '/super-admin/admins?page=1&limit=50',
        undefined,
        superAdmin,
      ),
      200,
    );
    check(
      'super-admin-cannot-wallet',
      await call('GET', '/wallet/me', undefined, superAdmin),
      403,
    );
    if (!state.adminFixture) {
      state.adminFixture = {
        email: `${state.runId}-admin@example.test`,
        password: `V5!aA9${randomBytes(24).toString('base64url')}`,
      };
      persist();
    }
    const fixture = state.adminFixture;
    if (!fixture.accountId) {
      if (fixture.creationAttemptedAt)
        throw Error('ADMIN_CREATION_RECONCILIATION_REQUIRED');
      fixture.creationAttemptedAt = new Date().toISOString();
      persist();
      const created = check(
        'super-admin-create-without-phone',
        await call(
          'POST',
          '/super-admin/admins',
          {
            email: fixture.email,
            password: fixture.password,
            fullName: `Auth V5 Admin fixture ${state.runId}`,
          },
          superAdmin,
        ),
        201,
        (b) => b.role === 'admin' && !!b.id,
      );
      fixture.accountId = created.id;
      persist();
    }
    admin = check(
      'new-admin-login-without-phone',
      await call('POST', '/auth/login', {
        email: fixture.email,
        password: fixture.password,
        role: 'admin',
      }),
      200,
      (b) => b.user?.id === fixture.accountId && b.user.role === 'admin',
    );
    check(
      'new-admin-me',
      await call('GET', '/auth/me', undefined, admin),
      200,
      (b) => b.user?.id === fixture.accountId,
    );
    check(
      'new-admin-profile',
      await call('GET', '/users/me/profile', undefined, admin),
      200,
    );
    check(
      'new-admin-dashboard',
      await call('GET', '/admin/dashboard', undefined, admin),
      200,
    );
    check(
      'new-admin-method-phone-exemption',
      await call('GET', '/auth/methods', undefined, admin),
      200,
      (b) =>
        !b.primary?.phone &&
        b.methods?.filter((m) => m.enabled).length === 1 &&
        b.methods.find((m) => m.method === 'email_password')?.enabled,
    );
    check(
      'admin-cannot-create-admin',
      await call(
        'POST',
        '/super-admin/admins',
        {
          email: `${state.runId}-forbidden@example.test`,
          password: fixture.password,
          fullName: 'Forbidden fixture',
        },
        admin,
      ),
      403,
    );
    check(
      'admin-cannot-wallet',
      await call('GET', '/wallet/me', undefined, admin),
      403,
    );
    state.adminVerifiedAt = new Date().toISOString();
    persist();
  } finally {
    for (const session of [superAdmin, admin])
      if (session) {
        try {
          await call('POST', '/auth/logout', {}, session);
        } catch {
          /* No sensitive diagnostic. */
        }
      }
  }
}
