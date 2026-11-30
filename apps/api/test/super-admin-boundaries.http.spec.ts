import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS, TUTOR_ID } from './read-test-app.js';

const LEARNER_ID = '66666666-6666-4666-8666-666666666666';
const SUPER_ADMIN_ID = '77777777-7777-4777-8777-777777777777';
const UNKNOWN_ID = '88888888-8888-4888-8888-888888888888';
const AUDIT_ID = '99999999-9999-4999-8999-999999999999';
const revision = '2026-12-01T08:30:00.000000Z';
const reason = 'Approved finance configuration review';
const settings = { platformFeeBps: 1000, revision, updatedAt: revision, accountSafety: { editable: false } };

type Role = 'learner' | 'tutor' | 'admin' | 'super_admin';
type Row = { id: string; role: Role; username: string; full_name: string; email: string; status: string };
type DirectoryWhere = { id?: string; role?: Role | { in: Role[] }; OR?: Array<Record<string, { contains: string }>> };

const users: Row[] = [
  { id: OTHER_ID, role: 'admin', username: 'team-operator', full_name: 'Team Operator', email: 'operator@test.invalid', status: 'active' },
  { id: SUPER_ADMIN_ID, role: 'super_admin', username: 'system-owner', full_name: 'System Owner', email: 'owner@test.invalid', status: 'active' },
  { id: LEARNER_ID, role: 'learner', username: 'student-one', full_name: 'Student One', email: 'student@test.invalid', status: 'active' },
  { id: TUTOR_ID, role: 'tutor', username: 'teacher-one', full_name: 'Teacher One', email: 'teacher@test.invalid', status: 'active' },
];

function matching(where: DirectoryWhere) {
  return users.filter(row =>
    (!where.id || row.id === where.id)
    && (!where.role || (typeof where.role === 'string' ? row.role === where.role : where.role.in.includes(row.role)))
    && (!where.OR || where.OR.some(filter => Object.entries(filter).some(([key, condition]) => {
      const found = row[key as keyof Row];
      return typeof found === 'string' && found.toLowerCase().includes(condition.contains.toLowerCase());
    }))),
  );
}

describe('Admin and Super Admin mounted-API contract, isolated auth and database fixtures', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;
  let directory: {
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    h = await createReadTestApp();
    directory = {
      findFirst: vi.fn(({ where }: { where: DirectoryWhere }) => matching(where)[0] ?? null),
      findMany: vi.fn(({ where, skip = 0, take }: { where: DirectoryWhere; skip?: number; take?: number }) => matching(where).slice(skip, take === undefined ? undefined : skip + take)),
      count: vi.fn(({ where }: { where: DirectoryWhere }) => matching(where).length),
    };
    Object.assign(h.db.public_users, directory);
    h.db.$queryRaw.mockImplementation(async (parts: TemplateStringsArray) => {
      const sql = parts.join('?');
      if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
        return [{ ...h.identity, role: h.identity.role, status: h.identity.status }];
      }
      if (sql.includes('tnm_private.admin_audit_history')) {
        return [{ id: AUDIT_ID, action: 'admin.user.update_status', created_at: new Date(revision), actor_user_id: OTHER_ID, reason }];
      }
      return [];
    });
  });

  afterEach(async () => { await h?.app.close(); });

  const http = () => request(h.app.getHttpServer());
  const as = (role: Role) => {
    h.identity.role = role;
    return { ...READ_CONTEXT_HEADERS, Authorization: 'Bearer valid' };
  };

  it('SA-01 filters the directory before paginating and counting', async () => {
    const headers = as('admin');
    const first = await http().get('/api/admin/users?page=1&limit=1').set(headers).expect(200);
    const second = await http().get('/api/admin/users?page=2&limit=1').set(headers).expect(200);
    expect(first.body.data.map((row: Row) => row.role)).toEqual(['learner']);
    expect(second.body.data.map((row: Row) => row.role)).toEqual(['tutor']);
    expect(first.body.meta).toMatchObject({ total: 2, hasMore: true });
    expect(second.body.meta).toMatchObject({ total: 2, hasMore: false });
    expect(directory.count.mock.calls).toHaveLength(2);
  });

  it('SA-02 returns zero rows and zero total for management account search terms', async () => {
    const headers = as('admin');
    for (const search of ['team-operator', 'owner@test.invalid']) {
      const res = await http().get('/api/admin/users').query({ search }).set(headers).expect(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.meta.total).toBe(0);
    }
    await http().get('/api/admin/users?role=super_admin').set(headers).expect(400);
  });

  it('SA-03 treats Super Admin detail and history as missing accounts', async () => {
    const headers = as('admin');
    for (const tail of ['', '/history']) {
      const missing = await http().get(`/api/admin/users/${UNKNOWN_ID}${tail}`).set(headers).expect(404);
      const protectedAccount = await http().get(`/api/admin/users/${SUPER_ADMIN_ID}${tail}`).set(headers).expect(404);
      expect(protectedAccount.body.message).toEqual(missing.body.message);
    }
    expect(h.db.$queryRaw.mock.calls.some(([sql]) => sql.join('?').includes('admin_audit_history'))).toBe(false);
  });

  it('SA-04 denies Admin management mutations and uses the same status for missing targets', async () => {
    const headers = as('admin');
    await http().patch(`/api/super-admin/admins/${OTHER_ID}/lock`).set(headers).send({ reason }).expect(403);
    const body = { status: 'suspended', reason };
    const missing = await http().patch(`/api/admin/users/${UNKNOWN_ID}/status`).set(headers).send(body).expect(404);
    const management = await http().patch(`/api/admin/users/${OTHER_ID}/status`).set(headers).send(body).expect(404);
    expect(management.body.message).toEqual(missing.body.message);
    expect(h.db.$queryRaw.mock.calls.some(([sql]) => sql.join('?').includes('admin_set_user_status'))).toBe(false);
  });

  it('SA-05 lists Admin targets only and SA-06 rejects an existing Tutor with no status change', async () => {
    const headers = as('super_admin');
    const admins = await http().get('/api/super-admin/admins').set(headers).expect(200);
    expect(admins.body.data).toEqual([expect.objectContaining({ id: OTHER_ID, role: 'admin' })]);
    for (const businessRoute of ['/api/admin/users', '/api/admin/classes', '/api/admin/appeals', '/api/admin/finance']) {
      await http().get(businessRoute).set(headers).expect(403);
    }

    const findUnique = h.db.public_users.findUnique.getMockImplementation()!;
    h.db.public_users.findUnique.mockImplementation((query) => {
      if (query.where.id === TUTOR_ID) return { role: 'tutor', status: 'active' };
      return findUnique(query);
    });
    const attempt = await http().patch(`/api/super-admin/admins/${TUTOR_ID}/lock`).set(headers).send({ reason });
    expect([403, 404]).toContain(attempt.status);
    expect(h.db.$queryRaw.mock.calls.some(([sql]) => sql.join('?').includes('super_admin_set_status'))).toBe(false);
  });

  it('SA-07, SA-11 and SA-13 retire Admin global settings and audit privileges', async () => {
    const headers = as('admin');
    await http().patch('/api/super-admin/settings').set(headers).send({ platformFeeBps: 2000, revision, reason }).expect(403);
    await http().patch('/api/super-admin/settings').set(headers).send({ autoSuspendThreshold: 3, revision, reason }).expect(403);
    await http().get('/api/admin/audit').set(headers).expect(404);
    await http().get('/api/super-admin/audit').set(headers).expect(403);
  });

  it('SA-12 rejects unknown safety fields, an out-of-range fee and an omitted revision', async () => {
    const headers = as('super_admin');
    await http().patch('/api/super-admin/settings').set(headers).send({ platformFeeBps: 2000, autoSuspendThreshold: 3, revision, reason }).expect(400);
    await http().patch('/api/super-admin/settings').set(headers).send({ platformFeeBps: 10001, revision, reason }).expect(400);
    await http().patch('/api/super-admin/settings').set(headers).send({ platformFeeBps: 2000, reason }).expect(400);
    expect(h.db.$queryRaw.mock.calls.some(([sql]) => sql.join('?').includes('super_admin_update_settings'))).toBe(false);
  });

  it('SA-15 exposes no update or deletion operation for system audit', async () => {
    const headers = as('super_admin');
    await http().patch('/api/super-admin/audit').set(headers).send({ id: AUDIT_ID }).expect(404);
    await http().delete(`/api/super-admin/audit/${AUDIT_ID}`).set(headers).expect(404);
    expect(h.db.$queryRaw).not.toHaveBeenCalled();
  });

  it('SA-16 keeps Admin user history for a Learner under its managed scope', async () => {
    const res = await http().get(`/api/admin/users/${LEARNER_ID}/history`).set(as('admin')).expect(200);
    expect(res.body.data).toEqual([expect.objectContaining({ id: AUDIT_ID, action: 'admin.user.update_status' })]);
    expect(h.db.$queryRaw.mock.calls.some(([sql, ...args]) =>
      sql.join('?').includes('admin_audit_history') && args.includes(LEARNER_ID) && args.includes('users'))).toBe(true);
  });

  it('SA-17 rejects Learner/Tutor and SA-18 rejects invalid or revoked application sessions', async () => {
    for (const role of ['learner', 'tutor'] as const) {
      const headers = as(role);
      await http().get('/api/super-admin/admins').set(headers).expect(403);
      await http().get('/api/super-admin/settings').set(headers).expect(403);
      await http().get('/api/super-admin/audit').set(headers).expect(403);
    }
    const headers = as('super_admin');
    await http().get('/api/super-admin/settings').set({ ...headers, Authorization: 'Bearer invalid' }).expect(401);
    h.db.sessions.findUnique.mockResolvedValueOnce(null);
    await http().get('/api/super-admin/settings').set(headers).expect(401);
    expect(h.db.$queryRaw).not.toHaveBeenCalled();
  });

  it('SA-08, SA-10 and SA-14 wire settings, revision conflict and audit to their database contracts', async () => {
    const headers = as('super_admin');
    const audit = { id: AUDIT_ID, actorId: OTHER_ID, actorRole: 'super_admin', action: 'super_admin.settings.platform_fee.update',
      entityType: 'platform_settings', entityId: null, correlationId: null, createdAt: revision, result: 'applied',
      before: { platformFeeBps: 1000 }, after: { platformFeeBps: 2000 } };
    const fallback = h.db.$queryRaw.getMockImplementation()!;
    let saved = false;
    h.db.$queryRaw.mockImplementation(async (parts: TemplateStringsArray, ...args: unknown[]) => {
      const sql = parts.join('?');
      if (sql.includes('super_admin_get_settings')) return [{ data: settings }];
      if (sql.includes('super_admin_update_settings')) {
        if (saved) throw Object.assign(new Error('Stale settings revision'), { code: 'PT409' });
        saved = true;
        const updated = { ...settings, platformFeeBps: 2000 };
        return [{ data: updated }];
      }
      if (sql.includes('super_admin_list_audit')) return [{ data: audit }];
      return fallback(parts, ...args);
    });
    const config = await http().get('/api/super-admin/settings').set(headers).expect(200);
    expect(config.body).toEqual(settings);
    const update = await http().patch('/api/super-admin/settings').set(headers).send({ platformFeeBps: 2000, revision, reason }).expect(200);
    expect(update.body.platformFeeBps).toBe(2000);
    expect(h.db.$queryRaw.mock.calls).toEqual(expect.arrayContaining([
      expect.arrayContaining([2000, revision, reason]),
    ]));
    const stale = await http().patch('/api/super-admin/settings').set(headers).send({ platformFeeBps: 1500, revision, reason }).expect(409);
    expect(stale.body.code).toBe('SYSTEM_SETTINGS_STALE_REVISION');
    const filters = { actorId: OTHER_ID, actorRole: 'super_admin', action: audit.action, entityType: 'platform_settings', entityId: AUDIT_ID,
      from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z', limit: 2 };
    const log = await http().get('/api/super-admin/audit').query(filters).set(headers).expect(200);
    expect(log.body).toEqual({ items: [audit], meta: { page: 1, limit: 2, hasNext: false } });
    const args = h.db.$queryRaw.mock.calls.find(([sql]) => sql.join('?').includes('super_admin_list_audit'))!;
    expect(args.slice(3)).toEqual([OTHER_ID, 'super_admin', audit.action, 'platform_settings', AUDIT_ID,
      new Date(filters.from), new Date(filters.to), 3, 0]);
  });
});
