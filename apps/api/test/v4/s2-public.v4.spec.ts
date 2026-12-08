import { readFileSync } from 'node:fs';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../src/generated/prisma/client.js';
import { createReadTestApp, OTHER_ID, project, READ_CONTEXT_HEADERS, TUTOR_ID } from '../read-test-app.js';

const access = { ...READ_CONTEXT_HEADERS, Cookie: 'tnm_access_dev=valid' };
const schoolPath = '/api/catalog/schools';
const privateValue = 'S2 private fixture';
const school = {
  schoolId: '50000000-0000-4000-8000-000000000001', schoolCode: 'S2-1', schoolName: 'Trường thử nghiệm',
  schoolLevels: ['UNIVERSITY'], schoolType: 'PUBLIC', administrativeArea: 'Vùng thử nghiệm', revision: 3,
};
const catalogs = [
  { id: '071', path: 'disciplines', model: 'disciplines', row: {
    id: '71000000-0000-4000-8000-000000000001', name: 'Nghệ thuật thử nghiệm', slug: 's2-art',
    level_scheme: 'skill', supports_age_filter: true,
  } },
  { id: '072', path: 'education-levels', model: 'education_levels', row: {
    id: '72000000-0000-4000-8000-000000000001', parent_id: null, name: 'Đại học thử nghiệm',
    code: 'S2_EDU', sort_order: 1, is_selectable: true,
  } },
  { id: '074', path: 'skill-levels', model: 'skill_levels', row: {
    id: '74000000-0000-4000-8000-000000000001', name: 'Sơ cấp thử nghiệm', code: 'S2_SKILL', sort_order: 1,
  } },
] as const;

it('T-API-071-CONTRACT T-API-072-CONTRACT T-API-073-CONTRACT T-API-074-CONTRACT documents anonymous catalog reads and protected details', () => {
  const { paths } = JSON.parse(readFileSync(new URL('../../../../docs/api/openapi.json', import.meta.url), 'utf8'));
  for (const route of ['disciplines', 'education-levels', 'schools', 'skill-levels']) {
    const operation = paths['/api/catalog/' + route].get;
    expect(operation.security).toEqual([]);
    expect(operation.responses).not.toHaveProperty('401');
  }
  for (const route of ['/api/tutors/{tutorId}', '/api/tutors/{tutorId}/offerings/{offeringId}', '/api/classes/{classId}', '/api/admin/catalog/schools']) {
    const operation = paths[route].get;
    expect(operation.security.length).toBeGreaterThan(0);
    expect(operation.responses).toHaveProperty('401');
  }
});

describe('S2 PUBLIC catalog HTTP with isolated Prisma fixtures', () => {
  let h: Awaited<ReturnType<typeof createReadTestApp>>;

  beforeEach(async () => {
    h = await createReadTestApp();
  });
  afterEach(async () => { await h.app.close(); });

  it.each(catalogs)('T-API-$id-CONTRACT T-API-$id-AUTH-RBAC projects public $path without a session', async ({ path, model, row }) => {
    const active = { ...row, is_active: true, created_by: privateValue };
    const archived = { ...row, name: 'Mục đã lưu trữ', is_active: false, created_by: privateValue };
    const findMany = vi.fn(async ({ where, select }) => [active, archived]
      .filter(item => item.is_active === where.is_active).map(item => project(item, select)));
    Object.assign(h.db, { [model]: { findMany } });
    for (const headers of [{}, access, { Cookie: 'tnm_access_dev=expired-fixture' }]) {
      const result = await request(h.app.getHttpServer()).get('/api/catalog/' + path)
        .set(headers).expect('Content-Type', /application\/json/).expect(200);
      expect(result.body).toEqual([row]);
      expect(result.text).not.toContain(privateValue);
    }
    expect(h.db.sessions.findUnique).not.toHaveBeenCalled();
    expect(findMany).toHaveBeenCalledTimes(3);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { is_active: true } }));
  });

  it.each([`/api/tutors/${TUTOR_ID}`, `/api/tutors/${TUTOR_ID}/offerings/${OTHER_ID}`,
    `/api/classes/${OTHER_ID}`, '/api/admin/catalog/schools', '/api/admin/catalog/education-content'])
    ('TF-PUBLIC-02 retains 401 for guest or expired session on %s', async (path) => {
      const get = () => request(h.app.getHttpServer()).get(path);
      await get().expect(401);
      h.db.sessions.findUnique.mockResolvedValueOnce({ user_id: OTHER_ID, not_after: new Date('2000-01-01') });
      await get().set(access).expect(401);
      if (path.startsWith('/api/admin/')) {
        for (const role of ['learner', 'tutor', 'super_admin']) {
          h.identity.role = role;
          await get().set(access).expect(403);
        }
      }
      expect(h.db.$queryRaw).not.toHaveBeenCalled();
    });

  it('T-API-073-CONTRACT T-API-073-AUTH-RBAC T-API-073-QUERY-EDGE pages and filters public selectable schools', async () => {
    const second = { ...school, schoolId: '50000000-0000-4000-8000-000000000002', schoolName: 'Trường thử nghiệm 2' };
    h.db.$queryRaw.mockImplementationOnce(async (parts, ...args) => {
      const statement = Prisma.sql(parts, ...args);
      expect(statement.text).toContain('status =');
      expect(statement.text).toContain('ANY(school_levels)');
      expect(statement.text).toContain('unnest(aliases)');
      expect(statement.text).toContain('ORDER BY school_name, id');
      expect(statement.values).toEqual(expect.arrayContaining(['active', 'UNIVERSITY', 'Vùng thử nghiệm', 'S2', 2, 1]));
      return [school, second];
    });
    const result = await request(h.app.getHttpServer()).get(schoolPath)
      .query({ page: 2, limit: 1, group: 'UNIVERSITY', administrativeArea: ' Vùng thử nghiệm ', q: 'S2' })
      .expect('Content-Type', /application\/json/).expect(200);
    expect(result.body.data).toEqual([{ ...school, isSelectable: true }]);
    expect(result.body.meta).toEqual({ page: 2, limit: 1, hasMore: true });
    expect(result.body.groups).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'UNIVERSITY', isSelectable: false })]));
    expect(result.text).not.toMatch(/"sourceRef"|"aliases"|"successorId"/);

    for (const query of ['page=0', 'limit=51', 'page=1.5', 'group=UNKNOWN', 'q=%20%20', 'administrativeArea=%20',
      'page=1&page=2', 'private=true']) {
      await request(h.app.getHttpServer()).get(schoolPath + '?' + query).expect(400);
    }
    expect(h.db.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
