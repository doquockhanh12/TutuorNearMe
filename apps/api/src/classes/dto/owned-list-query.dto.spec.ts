import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ApplicationListQueryDto } from './owned-list-query.dto.js';

const validationErrors = (status: string) =>
  validateSync(plainToInstance(ApplicationListQueryDto, { status }), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('ApplicationListQueryDto', () => {
  it.each(['submitted', 'selected', 'rejected', 'withdrawn', 'schedule_conflict'])(
    'accepts persisted application status %s',
    (status) => {
      expect(validationErrors(status)).toHaveLength(0);
    },
  );

  it.each(['expired', 'pending', 'unknown'])('rejects unsupported status %s', (status) => {
    expect(validationErrors(status)).not.toHaveLength(0);
  });
});
