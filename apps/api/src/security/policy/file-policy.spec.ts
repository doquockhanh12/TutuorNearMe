import { describe, expect, it, vi } from 'vitest';
import { FilePolicyService, learningFileMaxBytes, type CatalogEntry, type CatalogPurpose,
  type DetectedFormat, type FileRevision, type ValidationAttestation } from './file-policy.js';

const file: FileRevision = { fileId: 'fixture', objectVersion: 'v1', sha256: 'a'.repeat(64), sizeBytes: 1024 };
const format: DetectedFormat = { format: 'unit-fixture', mime: 'application/x-unit-fixture', structure: 'SIMPLE' };
const signal = new AbortController().signal;
const purpose = 'unit-learning-original';
const revision = 'unit-policy';
const proof: ValidationAttestation = { ...file, ...format, purpose, policyRevision: revision, validatorRevision: 'validator-v1',
  structureVerified: true, magicAndMimeVerified: true };

function service(entry: Partial<CatalogEntry> = {}, result: DetectedFormat | null = format,
  workflow: CatalogPurpose['workflow'] = 'LEARNING_ORIGINAL') {
  const detect = vi.fn().mockResolvedValue(result);
  const validator = vi.fn().mockResolvedValue(proof);
  const entries: CatalogEntry[] = [{ ...format, policy: 'SCAN_REQUIRED', validate: validator, ...entry }];
  const catalog: CatalogPurpose[] = [{ purpose, workflow, maxBytes: 10 * 1024 * 1024, entries }];
  return { policy: new FilePolicyService(revision, catalog, detect), validator, detect };
}

describe('Server catalog FilePolicy decisions using isolated unit attestations', () => {
  it('requires a scan for an approved format and exactly bound technical validation', async () => {
    const { policy, detect, validator } = service();
    expect(await policy.decide(purpose, file, signal)).toEqual({ policy: 'SCAN_REQUIRED', attestation: proof });
    expect(detect).toHaveBeenCalledWith(file, signal);
    expect(validator).toHaveBeenCalledOnce();
  });

  it('rejects unknown purpose, unsupported actual MIME, and explicit rejects', async () => {
    const { policy, detect } = service();
    expect(await policy.decide('unlisted', file, signal)).toEqual({ policy: 'REJECT', reason: 'UNKNOWN_PURPOSE' });
    expect(detect).not.toHaveBeenCalled();
    for (const example of [service({}, null), service({}, { ...format, mime: 'application/x-other' }), service({ policy: 'REJECT' })]) {
      expect(await example.policy.decide(purpose, file, signal)).toEqual({ policy: 'REJECT', reason: 'UNAPPROVED_FORMAT' });
      expect(example.validator).not.toHaveBeenCalled();
    }
  });

  it('enforces the 6 MiB learning limit before I/O even when a catalog config allows larger files', async () => {
    const { policy, detect, validator } = service();
    expect(await policy.decide(purpose, { ...file, sizeBytes: learningFileMaxBytes + 1 }, signal))
      .toEqual({ policy: 'REJECT', reason: 'SIZE_LIMIT' });
    expect(detect).not.toHaveBeenCalled();
    validator.mockResolvedValue({ ...proof, sizeBytes: learningFileMaxBytes });
    expect((await policy.decide(purpose, { ...file, sizeBytes: learningFileMaxBytes }, signal)).policy).toBe('SCAN_REQUIRED');
  });

  it('requires an available deep validator and rejects failures and null proofs', async () => {
    expect(await service({ validate: undefined }).policy.decide(purpose, file, signal))
      .toEqual({ policy: 'REJECT', reason: 'MISSING_VALIDATOR' });
    const { policy, validator } = service();
    validator.mockRejectedValueOnce(new Error('fixture unavailable')).mockResolvedValueOnce(null);
    for (let i = 0; i < 2; i++) expect((await policy.decide(purpose, file, signal)).policy).toBe('REJECT');
  });

  it.each([{ fileId: 'other' }, { objectVersion: 'v2' }, { sha256: 'b'.repeat(64) }, { purpose: 'elsewhere' },
    { structureVerified: false }, { magicAndMimeVerified: false }, { policyRevision: 'v2' }, { validatorRevision: '' }])(
    'rejects a stale or incomplete validator attestation %#', async changes => {
      const { policy, validator } = service();
      validator.mockResolvedValue({ ...proof, ...changes });
      expect(await policy.decide(purpose, file, signal)).toEqual({ policy: 'REJECT', reason: 'TECHNICAL_VALIDATION_FAILED' });
    });

  it('blocks OOXML archive candidates even when someone registers a catalog entry', async () => {
    const ooxml: DetectedFormat = { format: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', structure: 'ARCHIVE' };
    const { policy, validator } = service(ooxml, ooxml);
    expect(await policy.decide(purpose, file, signal)).toEqual({ policy: 'REJECT', reason: 'CONTAINER_VALIDATION_UNAVAILABLE' });
    expect(validator).not.toHaveBeenCalled();
  });

  it('preserves the delegated media preview path and never assigns it a scan verdict', async () => {
    const media: DetectedFormat = { ...format, structure: 'MEDIA_CONTAINER' };
    const { policy, validator } = service({ policy: 'PREVIEW_POLICY' }, media, 'PREVIEW_OCR');
    validator.mockResolvedValue({ ...proof, ...media });
    expect((await policy.decide(purpose, file, signal)).policy).toBe('REJECT');
    validator.mockResolvedValue({ ...proof, ...media, previewChecksComplete: true });
    expect((await policy.decide(purpose, file, signal)).policy).toBe('PREVIEW_POLICY');
    expect(() => service({ policy: 'SCAN_REQUIRED' }, media, 'PREVIEW_OCR')).toThrow();
  });

  it('requires explicitly approved text encoding and returns all restricted delivery obligations', async () => {
    const { policy, validator } = service({ policy: 'TEXT_SOURCE_RESTRICTED', permittedTextEncodings: ['utf-8'] });
    validator.mockResolvedValue({ ...proof, textEncoding: 'utf-16' });
    expect((await policy.decide(purpose, file, signal)).policy).toBe('REJECT');
    validator.mockResolvedValue({ ...proof, textEncoding: 'utf-8' });
    expect(await policy.decide(purpose, file, signal)).toMatchObject({ policy: 'TEXT_SOURCE_RESTRICTED',
      preview: 'ESCAPED', download: 'WARNED_ATTACHMENT', execution: 'FORBIDDEN' });
  });

  it('starts with no approved production formats if the server supplies an empty catalog', async () => {
    const detect = vi.fn();
    expect((await new FilePolicyService(revision, [], detect).decide(purpose, file, signal)).policy).toBe('REJECT');
    expect(detect).not.toHaveBeenCalled();
  });
});
