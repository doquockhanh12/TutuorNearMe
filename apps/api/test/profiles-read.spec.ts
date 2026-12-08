
import request from 'supertest';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import {
  createReadTestApp,
  OTHER_ID,
  TUTOR_ID,
  USER_ID,
  project, READ_CONTEXT_HEADERS} from './read-test-app.js';

let h: Awaited<ReturnType<typeof createReadTestApp>>;

beforeEach(async () => {
  h = await createReadTestApp();
});

afterEach(async () => {
  await h.app.close();
});

const get = (path: string) =>
  request(h.app.getHttpServer())
    .get(path)
    .set('Cookie', 'tnm_access_dev=valid').set(READ_CONTEXT_HEADERS);

describe(
  'Batch A profile GETs (real guards/services; database adapter mocked)',
  () => {
    it.each([
      '/api/users/me/profile',
      '/api/tutors/me/profile',
    ])('%s requires authentication', async (path) => {
      expect(
        (
          await request(h.app.getHttpServer())
            .get(path)
        ).status,
      ).toBe(401);
    });

    it.each([
      'learner',
      'tutor',
      'admin',
      'super_admin',
    ])(
      'self user profile permits %s and excludes KYC/auth secrets',
      async (role) => {
        h.identity.role = role;

        const r = await get('/api/users/me/profile');

        expect(r.status).toBe(200);
        expect(r.body.id).toBe(USER_ID);
        expect(r.body.auth_user_id).toBeUndefined();
        expect(r.body.legal_name).toBeUndefined();
        expect(r.body.metadata).toBeUndefined();

        expect(r.headers['cache-control']).toBe(
          'private, no-store',
        );

        expect(
          h.db.public_users.findUnique,
        ).toHaveBeenLastCalledWith(
          expect.objectContaining({
            where: { id: USER_ID },
          }),
        );
      },
    );

    it('rejects an expired session before resolving the self profile', async () => {
      h.db.sessions.findUnique.mockResolvedValueOnce({ user_id: OTHER_ID, not_after: new Date(0) });
      expect((await get('/api/users/me/profile')).status).toBe(401);
      expect(h.db.public_users.findUnique).not.toHaveBeenCalled();
    });

    it.each([
      'learner',
      'admin',
    ])(
      'tutor profile denies %s',
      async (role) => {
        h.identity.role = role;

        expect(
          (
            await get('/api/tutors/me/profile')
          ).status,
        ).toBe(403);

        expect(
          h.db.tutor_profiles.findUnique,
        ).not.toHaveBeenCalled();
      },
    );

    it(
      'reads owned tutor without subject tuition or private documents',
      async () => {
        h.identity.role = 'tutor';

        h.db.tutor_profiles.findUnique.mockImplementation(
          async ({ select }) =>
            project(
              {
                id: TUTOR_ID,
                user_id: USER_ID,
                availability_revision: 9007199254740993n,
                tutor_formats: [],
                tutor_levels: [],
                tutor_subjects: [
                  {
                    subject_id: OTHER_ID,
                    fee_per_session_minor:
                      9007199254740993n,
                    subjects: {
                      name: 'Mathematics',
                    },
                  },
                ],
                user_addresses: [],
                users_tutor_profiles_user_idTousers: {
                  display_name: 'Tutor',
                },
                tutor_verification_documents: [
                  { storage_key: 'private' },
                ],
                approved_by: OTHER_ID,
              },
              select,
            ),
        );

        const r = await get(
          '/api/tutors/me/profile',
        );

        expect(r.status).toBe(200);

        expect(r.body.availability_revision).toBe(
          '9007199254740993',
        );

        expect(
          r.body.tutor_subjects[0].fee_per_session_minor,
        ).toBeUndefined();

        expect(
          r.body.tutor_verification_documents,
        ).toBeUndefined();

        expect(
          r.body.approved_by,
        ).toBeUndefined();

        expect(
          r.body.base_fee_minor,
        ).toBeUndefined();

        expect(
          h.db.tutor_profiles.findUnique,
        ).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              user_id: USER_ID,
            },
          }),
        );

        expect(
          h.db.tutor_profiles.findUnique
            .mock.calls[0][0]
            .select.user_addresses.where,
        ).toEqual({
          user_id: USER_ID,
        });
      },
    );

    it(
      'returns 404 when own tutor profile is absent',
      async () => {
        h.identity.role = 'tutor';

        expect(
          (
            await get('/api/tutors/me/profile')
          ).status,
        ).toBe(404);
      },
    );

    it.each([
      '/api/users/me/profile',
      '/api/tutors/me/profile',
    ])(
      'rejects identity injection query on %s',
      async (path) => {
        h.identity.role = 'tutor';

        expect(
          (
            await get(
              `${path}?userId=${OTHER_ID}`,
            )
          ).status,
        ).toBe(400);
      },
    );

    it(
      'denies invalid roles and suspended accounts',
      async () => {
        h.identity.role = 'parent';

        expect(
          (
            await get('/api/users/me/profile')
          ).status,
        ).toBe(401);

        h.identity.role = 'learner';
        h.identity.status = 'suspended';

        expect(
          (
            await get('/api/users/me/profile')
          ).status,
        ).toBe(401);
      },
    );

    it(
      'returns 404 for absent self profile without trying another account',
      async () => {
        h.db.public_users.findUnique.mockImplementation(
          ({ where }) =>
            where.auth_user_id
              ? {
                  id: USER_ID,
                  ...h.identity,
                }
              : null,
        );

        expect(
          (
            await get('/api/users/me/profile')
          ).status,
        ).toBe(404);
      },
    );
  },
);
