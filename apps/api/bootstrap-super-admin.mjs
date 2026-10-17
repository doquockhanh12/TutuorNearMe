/**
 * One-time operator bootstrap for the first Super Admin.
 *
 * Run only after applying sql/super-admin-setup.sql.
 * Secrets (including the password) must be passed through the process
 * environment/secret manager, NEVER checked into the repository.
 * Requires a trusted operator PostgreSQL connection. Do not use tnm_backend.
 */
import { Client } from 'pg';

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error('Missing required bootstrap variable: ' + name);
  return value.trim();
}

const origin = new URL(required('SUPABASE_URL'));
if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') {
  throw new Error('SUPABASE_URL must be a secure origin');
}
const key = required('SUPABASE_SERVICE_ROLE_KEY');
const email = required('SUPER_ADMIN_EMAIL').toLowerCase();
const password = required('SUPER_ADMIN_PASSWORD');
const fullName = process.env.SUPER_ADMIN_NAME?.trim() || 'Super Admin';
const db = new Client({ connectionString: required('BOOTSTRAP_DATABASE_URL'), connectionTimeoutMillis: 8000 });
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || fullName.length > 150) {
  throw new Error('Invalid bootstrap email, password length or display name');
}

await db.connect();
try {
  const existing = await db.query("SELECT id FROM public.users WHERE role = 'super_admin' LIMIT 1");
  if (existing.rowCount) throw new Error('Super Admin already exists; bootstrap is intentionally one-time');

  const resp = await fetch(origin.origin + '/auth/v1/admin/users', {
    method: 'POST',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (!resp.ok) {
    // Never echo upstream bodies; they may contain personal or sensitive details.
    throw new Error('Supabase Auth user creation failed (HTTP ' + resp.status + ')');
  }
  const identity = await resp.json();
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(identity?.id || '')) {
    throw new Error('Supabase Auth returned an invalid account ID');
  }

  try {
    await db.query('BEGIN');
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('bootstrap-super-admin', 0))");
    const before = await db.query("SELECT id FROM public.users WHERE role = 'super_admin' LIMIT 1");
    if (before.rowCount) throw new Error('Super Admin was concurrently created');
    const insert = await db.query(
      `INSERT INTO public.users (auth_user_id, role, status, email, full_name, display_name)
       VALUES ($1::uuid, 'super_admin', 'active', $2, $3, $3)
       RETURNING id`, [identity.id, email, fullName],
    );
    await db.query(
      `INSERT INTO public.audit_logs
       (actor_user_id, action, entity_type, entity_id, after_data, metadata)
       VALUES ($1::uuid, 'super_admin.bootstrap', 'users', $1::uuid,
         '{"role":"super_admin","status":"active"}'::jsonb, '{}'::jsonb)`,
      [insert.rows[0].id],
    );
    await db.query('COMMIT');
    process.stdout.write('Super Admin account provisioned successfully.\n');
  } catch (error) {
    await db.query('ROLLBACK');
    process.stderr.write('Application bootstrap failed. Supabase Auth user may already exist; reconcile manually.\n');
    throw error;
  }
} finally {
  await db.end();
}
