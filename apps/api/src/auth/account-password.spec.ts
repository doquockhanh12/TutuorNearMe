import { describe, expect, it } from 'vitest';
import { hash } from 'bcryptjs';
import {
  hashAccountPassword,
  verifyAccountPassword,
} from './account-password.js';

describe('role account password boundary', { timeout: 20000 }, () => {
  it('salts each record and verifies the complete Unicode password', async () => {
    const password = 'Mật khẩu riêng 🔐 123';
    const a = await hashAccountPassword(password);
    const b = await hashAccountPassword(password);
    expect(a).not.toBe(b);
    expect(a).not.toContain(password);
    expect(await verifyAccountPassword(password, a)).toEqual({
      valid: true,
      resetRequired: false,
    });
    expect(await verifyAccountPassword(`${password}x`, a)).toEqual({
      valid: false,
      resetRequired: false,
    });
  });
  it('migrates an imported bcrypt record only after a correct password', async () => {
    const legacy = await hash('original role password', 4);
    expect(await verifyAccountPassword('wrong', legacy)).toEqual({
      valid: false,
      resetRequired: false,
    });
    const result = await verifyAccountPassword(
      'original role password',
      legacy,
    );
    expect(result.valid).toBe(true);
    if (!result.valid) throw new Error('Expected successful verification');
    expect(result.replacementHash).toMatch(/^\$tnm\$scrypt\$v1\$/);
    expect(
      await verifyAccountPassword(
        'original role password',
        result.replacementHash!,
      ),
    ).toMatchObject({ valid: true });
  });
  it('never accepts the truncated bcrypt prefix of a long password', async () => {
    const prefix = 'x'.repeat(72);
    expect(
      await verifyAccountPassword(`${prefix}tail`, await hash(prefix, 4)),
    ).toEqual({ valid: false, resetRequired: true });
  });
  it.each(['', '\ud800', 'x'.repeat(1025)])(
    'rejects invalid input without hashing',
    (password) => {
      expect(() => hashAccountPassword(password)).toThrow(
        'Invalid password input',
      );
    },
  );
  it.each([
    '',
    '$2b$31$' + 'a'.repeat(53),
    '$tnm$scrypt$v1$n=1,r=8,p=1$' + 'a'.repeat(43) + '$' + 'a'.repeat(86),
    'x'.repeat(257),
  ])('rejects malformed or unbounded stored parameters', async (encoded) => {
    expect((await verifyAccountPassword('candidate', encoded)).valid).toBe(
      false,
    );
  });
  it('keeps separate account credentials independent', async () => {
    const tutor = await hashAccountPassword('Tutor secret 123');
    const learner = await hashAccountPassword('Learner secret 456');
    expect(
      (await verifyAccountPassword('Tutor secret 123', learner)).valid,
    ).toBe(false);
    expect(
      (await verifyAccountPassword('Learner secret 456', tutor)).valid,
    ).toBe(false);
  });
});
