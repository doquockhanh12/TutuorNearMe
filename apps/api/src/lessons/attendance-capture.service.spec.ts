import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AttendanceCaptureService } from './attendance-capture.service.js';

const actor: AuthPrincipal = {
  userId: randomUUID(),
  authUserId: randomUUID(),
  sessionId: randomUUID(),
  role: 'tutor',
  expiresAt: 9999999999,
};
const lesson = randomUUID(),
  capture = randomUUID(),
  nonce = randomUUID();
const fixture = (query = vi.fn()) => {
  const tx = { $executeRaw: vi.fn(), $queryRaw: query };
  const prisma = {
    $transaction: vi.fn(async (work: (arg: unknown) => unknown) => work(tx)),
  };
  return {
    tx,
    prisma,
    service: new AttendanceCaptureService(
      prisma as unknown as PrismaService,
      new ConfigService({ ATTENDANCE_CLEANUP_ENABLED: 'false' }),
    ),
  };
};
describe('Attendance capture error and retry boundaries', () => {
  for (const failed of [false, true])
    it(`reports cleanup ${failed ? 'retry' : 'completion'} only after both private objects are confirmed absent`, async () => {
      const item = {
        captureId: capture,
        lease: randomUUID(),
        originalKey: `${lesson}/${randomUUID()}.png`,
        watermarkKey: `${lesson}/${randomUUID()}.watermark.png`,
      };
      const h = fixture(
        vi
          .fn()
          .mockResolvedValueOnce([{ data: [item] }])
          .mockResolvedValue([{ data: {} }]),
      );
      const transport = h.service as unknown as {
        deleteObjectAndVerify: (key: string) => Promise<void>;
      };
      const remove = vi
        .spyOn(transport, 'deleteObjectAndVerify')
        .mockResolvedValue(undefined);
      if (failed)
        remove
          .mockResolvedValueOnce(undefined)
          .mockRejectedValueOnce(
            new Error('private diagnostic must not escape'),
          );
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      try {
        expect(await h.service.cleanup()).toEqual({
          claimed: 1,
          completed: failed ? 0 : 1,
          retryRequired: failed ? 1 : 0,
        });
        expect(
          (h.tx.$queryRaw.mock.calls[1][0] as unknown as string[]).join(''),
        ).toContain(
          failed
            ? "attendance_capture_cleanup('failed'"
            : "attendance_capture_cleanup('complete'",
        );
        if (failed) {
          expect(log).toHaveBeenCalledWith(
            expect.stringContaining('watermark_delete'),
          );
          expect(JSON.stringify(log.mock.calls)).not.toContain(
            item.watermarkKey,
          );
          expect(JSON.stringify(log.mock.calls)).not.toContain(
            'private diagnostic',
          );
        }
      } finally {
        log.mockRestore();
      }
    });
  it('rejects a missing capture header before database or Storage access', async () => {
    const h = fixture();
    await expect(
      h.service.status(actor, lesson, capture, ''),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      h.service.upload(actor, lesson, randomUUID(), undefined),
    ).rejects.toMatchObject({ status: 400 });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });
  for (const [sql, status, code] of [
    ['AT006', 409, 'ATTENDANCE_CAPTURE_EXPIRED'],
    ['AT007', 403, 'LOCATION_PERMISSION_REQUIRED'],
    ['AT011', 409, 'ATTENDANCE_CHECKOUT_TOO_EARLY'],
    ['TF011', 409, 'LESSON_FUNDING_REQUIRED'],
    ['AT005', 404, 'ATTENDANCE_NOT_FOUND'],
  ])
    it(`maps Prisma adapter SQLSTATE ${sql} without exposing database details`, async () => {
      const h = fixture(
        vi.fn().mockRejectedValue({
          code: 'P2010',
          meta: {
            driverAdapterError: {
              cause: { originalCode: sql, message: 'private SQL details' },
            },
          },
        }),
      );
      await expect(
        h.service.status(actor, lesson, capture, nonce),
      ).rejects.toMatchObject({
        status,
        response: expect.objectContaining({ code }),
      });
    });
  it('does not expose a capture nonce, object paths or processing lease in a status response', async () => {
    const h = fixture(
      vi.fn().mockResolvedValue([
        {
          data: {
            captureId: capture,
            captureNonce: nonce,
            originalKey: 'private.png',
            processingLease: randomUUID(),
            state: 'open',
            expiresAt: new Date(Date.now() + 60000).toISOString(),
            gpsAttempts: [],
          },
        },
      ]),
    );
    const result = await h.service.status(actor, lesson, capture, nonce);
    expect(JSON.stringify(result)).not.toContain(nonce);
    expect(result).not.toHaveProperty('originalKey');
    expect(result).not.toHaveProperty('processingLease');
  });
  it('returns a committed submission without repeating Storage work', async () => {
    const result = {
      attendanceId: randomUUID(),
      verificationResult: 'verified',
    };
    const h = fixture(
      vi.fn().mockResolvedValue([{ data: { state: 'completed', result } }]),
    );
    expect(
      await h.service.submit(actor, lesson, {
        operationId: randomUUID(),
        captureId: capture,
        captureNonce: nonce,
      }),
    ).toEqual(result);
    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1);
  });
  it('releases a failed processing lease while preserving the original exception', async () => {
    const h = fixture();
    const prepared = {
      state: 'processing',
      captureId: capture,
      captureNonce: nonce,
      originalKey: `${lesson}/${randomUUID()}.png`,
      originalSha256: 'a'.repeat(64),
      originalSize: 1,
      processingLease: randomUUID(),
    };
    h.tx.$queryRaw
      .mockResolvedValueOnce([{ data: prepared }])
      .mockResolvedValueOnce([{ data: prepared }]);
    await expect(
      h.service.submit(actor, lesson, {
        operationId: randomUUID(),
        captureId: capture,
        captureNonce: nonce,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'ATTENDANCE_STORAGE_UNAVAILABLE',
      }),
    });
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(h.tx.$queryRaw.mock.calls[1].flat()).toContain('failed');
  });
});
