import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { RolesGuard } from '../src/auth/roles.guard.js';
import type { AuthenticatedRequest, AuthPrincipal } from '../src/auth/supabase-auth.guard.js';
import { LessonMaterialsController } from '../src/lessons/lesson-materials.controller.js';
import { LessonMaterialsService } from '../src/lessons/lesson-materials.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { CleanScanCache } from '../src/security/cache/clean-scan-cache.js';
import { ClamdInstreamScanner } from '../src/security/scanner/clamd-instream.js';
import { SecurityScanGateService } from '../src/security/security-scan-gate.service.js';

// Opt-in only. The supervised backend-run process must own the lease for the real Linux clamd socket.
describe.skipIf(process.env.SECURITY_CLAMD_REAL !== '1')('HTTP learning-file gate with attested ClamAV Lite', () => {
  it('rechecks cached PDF delivery and serves a freshly verified WebAssembly attachment when its cache write fails', async () => {
    const lessonId = randomUUID(), assignmentId = randomUUID();
    const actor: AuthPrincipal = { userId: randomUUID(), sessionId: randomUUID(), authUserId: randomUUID(),
      role: 'tutor', expiresAt: Math.floor(Date.now()/1000) + 60 };
    const pdf = await PDFDocument.create({ updateMetadata: false });
    pdf.addPage().drawText('Ordinary homework fixture');
    const valid = Buffer.from(await pdf.save({ useObjectStreams: false }));
    // A valid empty WebAssembly module. It is only streamed and delivered as an attachment.
    const wasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    const objects = [[valid, 'fixture.pdf'], [wasm, 'fixture.wasm']] as const;
    const attachments = objects.map(([bytes, originalName]) => {
      const id = randomUUID();
      return { bytes, reference: { id, storageObjectId: randomUUID(), storageVersion: '1', contentRevision: 1,
        objectKey: lessonId + '/' + id, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
        originalName } };
    });
    const events: string[] = [];
    const tx = {
      $executeRaw: () => Promise.resolve(1),
      $queryRaw: (sql: TemplateStringsArray, ...args: unknown[]) => {
        if (!sql.join('').includes('tnm_private.homework_submission_command')) throw new Error('Unexpected fixture transaction');
        const [account, session, lesson, assignment, action, json] = args;
        expect([account, session, lesson, assignment]).toEqual([actor.userId, actor.sessionId, lessonId, assignmentId]);
        const body = JSON.parse(String(json)) as { materialId?: string; submissionId?: string; contentRevision?: number };
        expect(['download','download-check']).toContain(action);
        const object = attachments.find(o => o.reference.id === (body.materialId ?? body.submissionId));
        if (!object) throw new Error('Unknown local fixture');
        if (action === 'download-check') expect(body.contentRevision).toBe(object.reference.contentRevision);
        events.push(String(action));
        return Promise.resolve([{ data: object.reference }]);
      },
    };
    const db = {
      $transaction: (work: (t: typeof tx) => Promise<unknown>) => work(tx),
      $queryRaw: (sql: TemplateStringsArray, ...args: unknown[]) => {
        if (sql.join('').includes('learning_file_workflow_scope')) {
          expect(args).toEqual([lessonId,actor.userId]);
          return Promise.resolve([{ scope: 1 }]);
        }
        if (sql.join('').includes('learning_file_is_blocked')) {
          const ref = attachments.find(o => o.reference.id === args[0])?.reference;
          expect(ref).toBeDefined();
          expect(args.slice(1)).toEqual([ref!.objectKey, JSON.stringify([ref!.storageObjectId,ref!.storageVersion])]);
          return Promise.resolve([{ blocked: false }]);
        }
        throw new Error('Unexpected fixture database query');
      },
    } as unknown as PrismaService;
    const config = new ConfigService({ SECURITY_LEARNING_FIXTURE_SCAN: 'on', SECURITY_LEARNING_FIXTURE_ENV: 'test',
      SECURITY_LEARNING_FIXTURE_LESSONS: lessonId, SECURITY_LEARNING_FIXTURE_ACCOUNTS: actor.userId,
      HOMEWORK_STORAGE_SWEEP_ENABLED: 'false', SUPABASE_URL: 'https://storage.invalid', SUPABASE_SERVICE_ROLE_KEY: 'isolated-test' });
    const gate = new SecurityScanGateService(config, db);
    const materials = new LessonMaterialsService(config, db, gate);
    const scan = vi.spyOn(ClamdInstreamScanner.prototype, 'scan'); // observe calls and results without replacing the implementation
    const cacheWrite = vi.spyOn(CleanScanCache.prototype, 'record');
    let app: INestApplication | undefined;
    try {
      vi.stubGlobal('fetch', (url: URL, init: RequestInit) => {
        expect(url.origin).toBe('https://storage.invalid');
        expect(init.method ?? 'GET').toBe('GET');
        if (url.pathname === '/storage/v1/bucket/lesson-materials-private') {
          events.push('bucket');
          return Promise.resolve(Response.json({ id: 'lesson-materials-private', public: false }));
        }
        const obj = attachments.find(o => url.pathname === '/storage/v1/object/lesson-materials-private/' + o.reference.objectKey);
        if (!obj) throw new Error('Unknown local Storage path');
        events.push('storage-read');
        return Promise.resolve(new Response(new Uint8Array(obj.bytes)));
      });
      const module = await Test.createTestingModule({ controllers: [LessonMaterialsController],
        providers: [{ provide: LessonMaterialsService, useValue: materials }] }).compile();
      app = module.createNestApplication();
      // Start at the authenticated application boundary with a fixed local account; run the real route role check.
      app.useGlobalGuards({ canActivate(context) {
        context.switchToHttp().getRequest<AuthenticatedRequest>().auth = actor;
        return true;
      } }, new RolesGuard(new Reflector()));
      app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
      await app.init();
      const path = '/lessons/' + lessonId + '/materials/' + assignmentId + '/submissions/';
      const client = request(app.getHttpServer());
      for (const expectedReads of [1,1]) {
        events.length = 0;
        const response = await client.get(path + attachments[0].reference.id + '/download').expect(200);
        expect(response.headers['content-type']).toContain('application/octet-stream');
        expect(response.headers['x-content-type-options']).toBe('nosniff');
        expect(response.body).toEqual(valid);
        expect(events[0]).toBe('download');
        expect(events.filter(e => e === 'storage-read')).toHaveLength(expectedReads);
        expect(events.lastIndexOf('download-check')).toBeGreaterThan(events.lastIndexOf('storage-read'));
        expect(scan).toHaveBeenCalledTimes(1);
        const result = await scan.mock.results[0].value;
        expect(result).toMatchObject({ status: 'CLEAN', settlement: 'SETTLED', runtime: {
          mode: 'LITE_REAL', ready: true, signatureProfile: 'LITE_DAILY_BYTECODE' }, object: { sha256: attachments[0].reference.sha256 } });
      }
      events.length = 0;
      cacheWrite.mockImplementationOnce(() => { throw new Error('fixture cache storage unavailable'); });
      const response = await client.get(path + attachments[1].reference.id + '/download').expect(200);
      expect(response.headers['content-type']).toContain('application/octet-stream');
      expect(response.headers['content-disposition']).toMatch(/^attachment;.*fixture\.wasm/u);
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.body).toEqual(wasm);
      expect(events[0]).toBe('download');
      expect(events.filter(e => e === 'storage-read')).toHaveLength(1);
      expect(scan).toHaveBeenCalledTimes(2);
      expect(await scan.mock.results[1].value).toMatchObject({
        status: 'CLEAN', settlement: 'SETTLED', object: { sha256: attachments[1].reference.sha256 },
      });
      const wasmDownload = path + attachments[1].reference.id + '/download';
      // The fresh scan after a cache write failure still uses the same account's quota.
      await client.get(wasmDownload).expect(429);
      expect(scan).toHaveBeenCalledTimes(2);
      await delay(10_050);
      const replay = await client.get(wasmDownload).expect(200);
      expect(replay.body).toEqual(wasm);
      expect(scan).toHaveBeenCalledTimes(3);
    } finally {
      await app?.close();
      vi.unstubAllGlobals();
      cacheWrite.mockRestore();
      scan.mockRestore();
    }
  }, 30_000);
});
