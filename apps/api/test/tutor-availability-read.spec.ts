
import request from 'supertest';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  createReadTestApp,
  OTHER_ID,
  TUTOR_ID,
  USER_ID, READ_CONTEXT_HEADERS} from './read-test-app.js';

type TestApp = Awaited<ReturnType<typeof createReadTestApp>>;

const ENDPOINT = '/api/tutors/me/availability';

const VALID_FROM = '2026-10-12T00:00:00Z';
const VALID_TO = '2026-10-19T00:00:00Z';

const range = (from = VALID_FROM, to = VALID_TO) =>
  `${ENDPOINT}?${new URLSearchParams({ from, to })}`;

describe('GET /api/tutors/me/availability', () => {
  let h: TestApp;
  let findMany: ReturnType<typeof vi.fn>;

  const authenticatedGet = (url: string) =>
    request(h.app.getHttpServer())
      .get(url)
      .set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS);

  beforeEach(async () => {
    h = await createReadTestApp();

    h.identity.role = 'tutor';

    h.db.tutor_profiles.findUnique.mockResolvedValue({
      id: TUTOR_ID,
      availability_revision: 12n,
    });

    findMany = vi.fn().mockResolvedValue([]);

    Object.assign(h.db, {
      tutor_availability_slots: { findMany },
    });
  });

  afterEach(async () => {
    await h.app.close();
    vi.restoreAllMocks();
  });

  it('requires authentication', async () => {
    const response = await request(h.app.getHttpServer())
      .get(range());

    expect(response.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it.each(['learner', 'admin'])(
    'denies the %s role',
    async (role) => {
      h.identity.role = role;

      const response = await authenticatedGet(range());

      expect(response.status).toBe(403);
      expect(findMany).not.toHaveBeenCalled();
    },
  );

  it('denies suspended tutor accounts', async () => {
    h.identity.status = 'suspended';

    const response = await authenticatedGet(range());

    expect(response.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('retired global schedule returns 410 even without a Tutor profile', async () => {h.db.tutor_profiles.findUnique.mockResolvedValue(null); const response=await authenticatedGet(range()); expect(response.status).toBe(410); expect(response.body.code).toBe('GLOBAL_AVAILABILITY_REMOVED'); expect(findMany).not.toHaveBeenCalled();});

  it('does not advertise an empty global schedule or a revision', async () => {const response=await authenticatedGet(range());expect(response.status).toBe(410);expect(response.body.code).toBe('GLOBAL_AVAILABILITY_REMOVED');expect(response.body).not.toHaveProperty('slots');expect(response.body).not.toHaveProperty('availability_revision');expect(response.headers['cache-control']).toBe('no-store');expect(findMany).not.toHaveBeenCalled();});

  it('never reads another account or any legacy global slot after retirement', async () => {findMany.mockResolvedValue([{id:'private-legacy-slot',tutor_id:OTHER_ID}]);const response=await authenticatedGet(range());expect(response.status).toBe(410);expect(JSON.stringify(response.body)).not.toContain('private-legacy-slot');expect(findMany).not.toHaveBeenCalled();});

  it('does not serialize legacy available or invalidated slots', async () => {findMany.mockResolvedValue([{id:'old-available',status:'available',starts_at:new Date()},{id:'old-invalidated',status:'invalidated'}]);const response=await authenticatedGet(range());expect(response.status).toBe(410);expect(JSON.stringify(response.body)).not.toMatch(/old-available|old-invalidated/);expect(findMany).not.toHaveBeenCalled();});

  it('does not resurrect a legacy schedule from a large revision', async () => {h.db.tutor_profiles.findUnique.mockResolvedValue({id:TUTOR_ID,availability_revision:9007199254740993n});const response=await authenticatedGet(range());expect(response.status).toBe(410);expect(response.body.code).toBe('GLOBAL_AVAILABILITY_REMOVED');expect(findMany).not.toHaveBeenCalled();});

  it('valid timezone offsets still return the explicit retirement contract', async () => {const response=await authenticatedGet(range('2026-10-12T00:00:00+07:00','2026-10-19T00:00:00+07:00'));expect(response.status).toBe(410);expect(response.body.code).toBe('GLOBAL_AVAILABILITY_REMOVED');expect(findMany).not.toHaveBeenCalled();});

  it.each([
    'from=2026-10-12T00:00:00Z',
    'to=2026-10-19T00:00:00Z',
    '',
    'from=abc&to=xyz',
    'from=2026-10-12&to=2026-10-19',
    'from=2026-10-12T00:00:00&to=2026-10-19T00:00:00Z',
    'from=2026-02-30T00:00:00Z&to=2026-03-01T00:00:00Z',
    'from=2026-10-19T00:00:00Z&to=2026-10-12T00:00:00Z',
    'from=2026-10-12T00:00:00Z&to=2026-10-12T00:00:00Z',
    'from=2026-10-01T00:00:00Z&to=2026-11-02T00:00:00Z',
    `from=${VALID_FROM}&to=${VALID_TO}&userId=${OTHER_ID}`,
    `from=${VALID_FROM}&to=${VALID_TO}&tutorId=${OTHER_ID}`,
    `from=${VALID_FROM}&to=${VALID_TO}&status=available`,
    `from=${VALID_FROM}&to=${VALID_TO}&from=${VALID_FROM}`,
  ])('rejects invalid query: %s', async (query) => {
    const url = query ? `${ENDPOINT}?${query}` : ENDPOINT;

    const response = await authenticatedGet(url);

    expect(response.status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('does not perform database mutations', async () => {
    const create = vi.fn();
    const update = vi.fn();
    const remove = vi.fn();

    const availabilityDelegate = {
        findMany,
        create,
        update,
        delete: remove,
    };

    Object.assign(h.db, {
        tutor_availability_slots: availabilityDelegate,
    });
    const response = await authenticatedGet(range());

    expect(response.status).toBe(410);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});
