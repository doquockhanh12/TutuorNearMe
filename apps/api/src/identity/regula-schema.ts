import { ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';

export type ProviderObject = Record<string, unknown>;
export const object = (value: unknown): ProviderObject => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) schemaError();
  return value as ProviderObject;
};
export const array = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) schemaError();
  return value;
};
export function schemaError(): never { throw new ServiceUnavailableException({ code: 'KYC_PROVIDER_SCHEMA_INVALID', message: 'KYC_PROVIDER_SCHEMA_INVALID' }); }
export function evidenceError(kind: 'DOCUMENT' | 'FACE' | 'NFC' | 'LIVENESS' | 'TRANSACTION_BINDING' | 'DOCUMENT_CONSISTENCY'): never {
  throw new UnprocessableEntityException({ code: `KYC_${kind}_EVIDENCE_UNVERIFIED`, message: 'Required provider evidence is not valid' });
}
export function imageEvidence(value: unknown): { base64: string; mimeType: 'image/png' | 'image/jpeg' } {
  if (typeof value !== 'string' || value.length < 16 || value.length > 8_000_000
    || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) schemaError();
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) schemaError();
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { base64: value, mimeType: 'image/png' };
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217) return { base64: value, mimeType: 'image/jpeg' };
  return schemaError();
}
export const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
