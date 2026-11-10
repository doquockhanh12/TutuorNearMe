import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateReviewDto } from '../reviews/review.dto.js';
import {
  AttendanceCaptureIntentDto,
  AttendanceGpsDto,
  CompletionReviewDto,
  LessonAttendanceDto,
} from './completion.dto.js';

const operationId = '00000000-0000-4000-8000-000000000001';
const evidenceId = '00000000-0000-4000-8000-000000000002';
const errors = (type: new () => object, value: object) =>
  validateSync(plainToInstance(type, value), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('Canonical learner rating scale', () => {
  it.each([1, 6, 9, 10])(
    'accepts rating %s for reviews and completion assessments',
    (rating) => {
      expect(errors(CreateReviewDto, { operationId, rating })).toEqual([]);
      expect(
        errors(CompletionReviewDto, {
          operationId,
          rating,
          decision: 'approve',
          assessment: 'Assessment of this lesson',
        }),
      ).toEqual([]);
    },
  );
  it.each([0, 11, 8.5, '10'])('rejects rating %s in both flows', (rating) => {
    expect(errors(CreateReviewDto, { operationId, rating })).not.toEqual([]);
    expect(
      errors(CompletionReviewDto, {
        operationId,
        rating,
        decision: 'approve',
        assessment: 'Assessment of this lesson',
      }),
    ).not.toEqual([]);
  });
});

describe('Private in-person attendance submission', () => {
  const capture = {
    operationId,
    captureId: evidenceId,
    captureNonce: '00000000-0000-4000-8000-000000000003',
  };
  const measured = {
    ...capture,
    outcome: 'measured',
    latitude: 10.8,
    longitude: 106.7,
    accuracyM: 12,
  };
  it.each(['check_in', 'check_out'])(
    'requires a bound capture and measured location through the separate APIs for %s',
    (eventType) => {
      expect(
        errors(AttendanceCaptureIntentDto, { operationId, eventType }),
      ).toEqual([]);
      expect(errors(LessonAttendanceDto, capture)).toEqual([]);
      expect(errors(AttendanceGpsDto, measured)).toEqual([]);
      for (const field of ['captureId', 'captureNonce']) {
        const input: Record<string, unknown> = { ...capture };
        delete input[field];
        expect(errors(LessonAttendanceDto, input)).not.toEqual([]);
      }
      for (const field of ['latitude', 'longitude', 'accuracyM']) {
        const input: Record<string, unknown> = { ...measured };
        delete input[field];
        expect(errors(AttendanceGpsDto, input)).not.toEqual([]);
      }
    },
  );
  it.each([
    { latitude: 91 },
    { longitude: -181 },
    { accuracyM: 0 },
    { accuracyM: Infinity },
    { latitude: NaN },
    { recordedAt: '2026-10-21T01:00:00Z' },
    { verificationResult: 'verified' },
  ])('rejects invalid locations or client-owned verification: %j', (patch) => {
    expect(errors(AttendanceGpsDto, { ...measured, ...patch })).not.toEqual([]);
  });
  it.each(['timeout', 'unavailable', 'permission_denied'])(
    'validates non-measured outcome %s without invented coordinates',
    (outcome) => {
      expect(errors(AttendanceGpsDto, { ...capture, outcome })).toEqual([]);
    },
  );
  it.each([
    'status',
    'recordedAt',
    'verificationResult',
    'latitude',
    'ownerId',
  ])('does not trust final submission field %s', (field) => {
    expect(
      errors(LessonAttendanceDto, { ...capture, [field]: 'forged' }),
    ).not.toEqual([]);
  });
});
