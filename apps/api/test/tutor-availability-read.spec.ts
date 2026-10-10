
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
  USER_ID,
} from './read-test-app.js';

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
      .set('Cookie', 'tnm_access_dev=valid');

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

    expect(response.status).toBe(403);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('returns 404 when the tutor profile is absent', async () => {
    h.db.tutor_profiles.findUnique.mockResolvedValue(null);

    const response = await authenticatedGet(range());

    expect(response.status).toBe(404);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('returns an empty schedule and the exact revision', async () => {
    const response = await authenticatedGet(range());

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      availability_revision: '12',
      slots: [],
    });

    expect(response.headers['cache-control'])
      .toBe('private, no-store');
  });

  it('reads only slots belonging to the authenticated tutor', async () => {
    const response = await authenticatedGet(range());

    expect(response.status).toBe(200);

    expect(h.db.tutor_profiles.findUnique)
      .toHaveBeenCalledWith({
        where: { user_id: USER_ID },
        select: {
          id: true,
          availability_revision: true,
        },
      });

    expect(findMany).toHaveBeenCalledWith({
      where: {
        tutor_id: TUTOR_ID,
        starts_at: {
          lt: new Date(VALID_TO),
        },
        ends_at: {
          gt: new Date(VALID_FROM),
        },
      },
      select: {
        id: true,
        starts_at: true,
        ends_at: true,
        status: true,
        session_minutes_snapshot: true,
        invalidated_at: true,
        invalidated_reason: true,
      },
      orderBy: [
        { starts_at: 'asc' },
        { id: 'asc' },
      ],
    });
  });

  it('serializes dates and preserves slot statuses', async () => {
    findMany.mockResolvedValue([
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        starts_at: new Date('2026-10-13T11:00:00Z'),
        ends_at: new Date('2026-10-13T12:30:00Z'),
        status: 'available',
        session_minutes_snapshot: 90,
        invalidated_at: null,
        invalidated_reason: null,
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        starts_at: new Date('2026-10-14T11:00:00Z'),
        ends_at: new Date('2026-10-14T12:30:00Z'),
        status: 'invalidated',
        session_minutes_snapshot: 90,
        invalidated_at: new Date('2026-10-12T11:00:00Z'),
        invalidated_reason: 'booking_conflict',
      },
    ]);

    const response = await authenticatedGet(range());

    expect(response.status).toBe(200);
    expect(response.body.availability_revision).toBe('12');
    expect(response.body.slots).toHaveLength(2);

    expect(response.body.slots[0]).toMatchObject({
      status: 'available',
      starts_at: '2026-10-13T11:00:00.000Z',
      ends_at: '2026-10-13T12:30:00.000Z',
      session_minutes_snapshot: 90,
    });

    expect(response.body.slots[1]).toMatchObject({
      status: 'invalidated',
      invalidated_at: '2026-10-12T11:00:00.000Z',
      invalidated_reason: 'booking_conflict',
    });
  });

  it('preserves large BigInt revisions exactly', async () => {
    h.db.tutor_profiles.findUnique.mockResolvedValue({
      id: TUTOR_ID,
      availability_revision: 9007199254740993n,
    });

    const response = await authenticatedGet(range());

    expect(response.status).toBe(200);
    expect(response.body.availability_revision)
      .toBe('9007199254740993');
  });

  it('supports explicit timezone offsets', async () => {
    const response = await authenticatedGet(
      range(
        '2026-10-12T00:00:00+07:00',
        '2026-10-19T00:00:00+07:00',
      ),
    );

    expect(response.status).toBe(200);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          starts_at: {
            lt: new Date('2026-10-18T17:00:00Z'),
          },
          ends_at: {
            gt: new Date('2026-10-11T17:00:00Z'),
          },
        }),
      }),
    );
  });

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

    expect(response.status).toBe(200);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});
