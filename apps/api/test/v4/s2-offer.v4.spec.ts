import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ClassesReadService } from '../../src/classes/classes-read.service.js';
import { ClassesService } from '../../src/classes/classes.service.js';
import { createReadTestApp, OTHER_ID, READ_CONTEXT_HEADERS } from '../read-test-app.js';

describe('T-API-133-AUTH-RBAC T-API-134-AUTH-RBAC protect Tutor Offering reads', () => {
  let fixture: Awaited<ReturnType<typeof createReadTestApp>>;
  const list = vi.fn();
  const detail = vi.fn();
  const paths = ['/api/tutors/me/offerings', '/api/tutors/me/offerings/' + OTHER_ID];

  beforeAll(async () => {
    fixture = await createReadTestApp();
    vi.spyOn(fixture.app.get(ClassesReadService), 'ownOfferings').mockImplementation(list);
    vi.spyOn(fixture.app.get(ClassesService), 'offeringDetail').mockImplementation(detail);
  });
  afterAll(async () => { await fixture?.app.close(); });

  it.each(['admin', 'super_admin'])('rejects the %s role before looking up Tutor data', async role => {
    fixture.identity.role = role;
    for (const path of paths) await request(fixture.app.getHttpServer()).get(path)
      .set(READ_CONTEXT_HEADERS).set('Authorization', 'Bearer valid').expect(403);
    expect(list).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
  });

  it('does not call either read after session expiry', async () => {
    fixture.identity.role = 'tutor';
    for (const path of paths) {
      fixture.db.sessions.findUnique.mockResolvedValueOnce({ user_id: OTHER_ID, not_after: new Date(0) });
      await request(fixture.app.getHttpServer()).get(path)
        .set(READ_CONTEXT_HEADERS).set('Authorization', 'Bearer valid').expect(401);
    }
    expect(list).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
  });
});
