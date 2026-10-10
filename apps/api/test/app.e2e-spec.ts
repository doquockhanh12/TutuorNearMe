import request from 'supertest';
import { createReadTestApp } from './read-test-app.js';

describe('AppController (e2e)', () => {
  let harness: Awaited<ReturnType<typeof createReadTestApp>>;

  beforeEach(async () => {
    harness = await createReadTestApp();
  });

  it('/api (GET) preserves the root response for an authenticated user', () => {
    return request(harness.app.getHttpServer())
      .get('/api')
      .set('Cookie', 'tnm_access_dev=valid')
      .expect(200)
      .expect('Hello World!');
  });

  it('/api (GET) enforces the existing global auth guard', () => {
    return request(harness.app.getHttpServer()).get('/api').expect(401);
  });

  afterEach(async () => {
    await harness.app.close();
  });
});
