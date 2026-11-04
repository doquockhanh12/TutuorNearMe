import 'reflect-metadata';
import {
  ForbiddenException,
  UnauthorizedException,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { RolesGuard } from '../src/auth/roles.guard.js';
import type { AuthPrincipal } from '../src/auth/supabase-auth.guard.js';
import { privateFileResponse } from '../src/common/private-file-response.js';
import { TutorDocumentsController } from '../src/tutors/tutor-documents.controller.js';
import { TutorDocumentsService } from '../src/tutors/tutor-documents.service.js';
import { AvatarsController } from '../src/users/avatars.controller.js';
import { AvatarsService } from '../src/users/avatars.service.js';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
describe('Private file delivery HTTP contracts (service doubles)', () => {
  let app: INestApplication;
  let role: AuthPrincipal['role'] = 'tutor';
  const documents = { content: vi.fn() };
  const avatars = { content: vi.fn() };
  const get = (path: string) =>
    request(app.getHttpServer())
      .get(`/api/${path}`)
      .set('Authorization', 'Bearer valid');
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TutorDocumentsController, AvatarsController],
      providers: [
        { provide: TutorDocumentsService, useValue: documents },
        { provide: AvatarsService, useValue: avatars },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalGuards(
      {
        canActivate(context) {
          const req = context.switchToHttp().getRequest();
          if (req.headers.authorization !== 'Bearer valid')
            throw new UnauthorizedException();
          req.auth = { userId: id, role };
          return true;
        },
      },
      new RolesGuard(new Reflector()),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });
  beforeEach(() => {
    role = 'tutor';
    vi.clearAllMocks();
    documents.content.mockResolvedValue({
      buffer: Buffer.from('validated PDF fixture'),
      mimeType: 'application/pdf',
    });
    avatars.content.mockResolvedValue({
      buffer: Buffer.from('validated image fixture'),
      mimeType: 'image/png',
    });
  });
  afterAll(async () => {
    await app.close();
  });
  it('requires authenticated tutor for owner document bytes', async () => {
    const path = `tutors/me/documents/${id}/content`;
    await request(app.getHttpServer()).get(`/api/${path}`).expect(401);
    for (const denied of ['learner', 'admin', 'super_admin'] as const) {
      role = denied;
      await get(path).expect(403);
    }
    expect(documents.content).not.toHaveBeenCalled();
  });
  it('validates UUID/query and sets isolated no-store/nosniff delivery', async () => {
    await get('tutors/me/documents/invalid/content').expect(400);
    await get(`tutors/me/documents/${id}/content?ownerId=${other}`).expect(400);
    await get(`tutors/me/documents/${id}/content`)
      .expect(200)
      .expect('Content-Type', 'application/pdf')
      .expect('Content-Security-Policy', "default-src 'none'; sandbox")
      .expect('X-Content-Type-Options', 'nosniff')
      .expect('Cache-Control', 'private, no-store');
    expect(documents.content).toHaveBeenCalledWith(
      id,
      id,
      expect.any(AbortSignal),
    );
  });
  it('preserves service ownership denial without returning bytes', async () => {
    documents.content.mockRejectedValue(new ForbiddenException());
    await get(`tutors/me/documents/${other}/content`).expect(403);
    expect(documents.content).toHaveBeenCalledWith(
      id,
      other,
      expect.any(AbortSignal),
    );
  });
  it('allows only learner/tutor/admin authenticated avatar readers', async () => {
    await request(app.getHttpServer())
      .get(`/api/users/${other}/avatar/content`)
      .expect(401);
    role = 'super_admin';
    await get(`users/${other}/avatar/content`).expect(403);
    for (const permitted of ['learner', 'tutor', 'admin'] as const) {
      role = permitted;
      await get(`users/${other}/avatar/content`)
        .expect(200)
        .expect('Content-Type', 'image/png')
        .expect('X-Content-Type-Options', 'nosniff')
        .expect('Cache-Control', 'private, no-store');
    }
    expect(avatars.content).toHaveBeenCalledWith(
      id,
      other,
      expect.any(AbortSignal),
    );
  });
  it('resolves me from session and never accepts arbitrary ownership fields', async () => {
    await get('users/me/avatar/content?userId=' + other).expect(400);
    await get('users/me/avatar/content').expect(200);
    expect(avatars.content).toHaveBeenCalledWith(
      id,
      id,
      expect.any(AbortSignal),
    );
  });
});

describe('Private download cancellation', () => {
  it('retains capacity until HTTP finish and releases slow-client slots', async () => {
    const responses = Array.from(
      { length: 5 },
      () => new EventEmitter() as Response,
    );
    const requests = Array.from(
      { length: 5 },
      () => new EventEmitter() as Request,
    );
    const read = vi
      .fn()
      .mockResolvedValue({
        buffer: Buffer.from('safe'),
        mimeType: 'image/png',
      });
    const pending = responses.map((response, index) =>
      privateFileResponse(requests[index], response, read),
    );
    try {
      await Promise.all(pending.slice(0, 4));
      expect(read).toHaveBeenCalledTimes(4);
      responses[0].emit('finish');
      await pending[4];
      expect(read).toHaveBeenCalledTimes(5);
    } finally {
      responses.forEach((response) => response.emit('finish'));
    }
    expect(requests.every((req) => req.listenerCount('aborted') === 0)).toBe(
      true,
    );
  });
  it('aborts I/O on disconnect and removes its listeners on failure', async () => {
    const req = new EventEmitter() as Request;
    const res = new EventEmitter() as Response;
    const pending = privateFileResponse(
      req,
      res,
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
        }),
    );
    res.emit('close');
    await expect(pending).rejects.toThrow('aborted');
    expect(req.listenerCount('aborted')).toBe(0);
    expect(res.listenerCount('close')).toBe(0);
  });
});
