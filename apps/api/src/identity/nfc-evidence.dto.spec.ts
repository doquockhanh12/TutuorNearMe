import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CompleteNfcDto } from './nfc-evidence.dto.js';
import { derChildren, derOnly, findBerTag } from './nfc-der.js';

const body = () => ({ verificationId: '11111111-1111-4111-8111-111111111111', operationId: '22222222-2222-4222-8222-222222222222',
  challenge: '1122334455667788', sod: 'b3BhcXVl', dataGroups: [{ number: 1, data: 'b3BhcXVl' }, { number: 2, data: 'b3BhcXVl' }] });
const errors = (value: unknown) => validate(plainToInstance(CompleteNfcDto, value), { whitelist: true, forbidNonWhitelisted: true });

describe('NFC transport validation is not proof of chip authenticity', () => {
  it('accepts only the bounded raw-evidence envelope, not claims of success', async () => {
    expect(await errors(body())).toHaveLength(0);
    for (const field of ['verified', 'pa', 'aa', 'ca', 'ownerId', 'tutorId', 'portraitBase64', 'status', 'trustAnchors', 'certificates']) {
      expect((await errors({ ...body(), [field]: true })).length).toBeGreaterThan(0);
    }
  });
  it('rejects duplicate groups, restricted biometrics and malformed identifiers', async () => {
    expect((await errors({ ...body(), dataGroups: [{ number: 1, data: 'b3BhcXVl' }, { number: 1, data: 'b3BhcXVl' }] })).length).toBeGreaterThan(0);
    for (const number of [3, 4, 13, 17, 1.1, '1']) {
      expect((await errors({ ...body(), dataGroups: [{ number, data: 'b3BhcXVl' }, { number: 2, data: 'b3BhcXVl' }] })).length).toBeGreaterThan(0);
    }
    expect((await errors({ ...body(), operationId: 'not-a-uuid' })).length).toBeGreaterThan(0);
    expect((await errors({ ...body(), challenge: '1122' })).length).toBeGreaterThan(0);
    expect((await errors({ ...body(), activeAuthentication: { signature: 'b3BhcXVl', passed: true } })).length).toBeGreaterThan(0);
  });
  it('rejects indefinite/truncated ASN.1 and trailing bytes', () => {
    for (const data of ['30800000', '308200ff01', '300000']) expect(() => derOnly(Buffer.from(data, 'hex'))).toThrow();
    expect(() => derChildren(derOnly(Buffer.from('300102', 'hex')))).toThrow();
  });
  it('does not parse a constructed biometric image tag as nested ASN.1', () => {
    const dg2 = derOnly(Buffer.from('750b7f2e084641430030313000', 'hex'));
    expect(findBerTag(dg2, 0x5f2e)).toEqual([]);
    expect(findBerTag(dg2, 0x7f2e)).toHaveLength(1);
  });
});
