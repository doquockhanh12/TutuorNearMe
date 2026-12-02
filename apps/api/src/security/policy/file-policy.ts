import { createHash } from 'node:crypto';

export const learningFileMaxBytes = 6 * 1024 * 1024;
export type FilePolicy = 'PREVIEW_POLICY' | 'SCAN_REQUIRED' | 'TEXT_SOURCE_RESTRICTED' | 'REJECT';
type Workflow = 'LEARNING_ORIGINAL' | 'OTHER_ORIGINAL' | 'PREVIEW_OCR';

export interface FileRevision {
  readonly fileId: string;
  readonly objectVersion: string;
  readonly sha256: string;
  readonly sizeBytes: number;
}

// The detector and validators load the private revision identified here. No client MIME or filename enters the decision.
export interface DetectedFormat {
  readonly format: string;
  readonly mime: string;
  readonly structure: 'SIMPLE' | 'MEDIA_CONTAINER' | 'ARCHIVE' | 'VALIDATED_OOXML';
}

export interface ValidationAttestation extends FileRevision, DetectedFormat {
  readonly purpose: string;
  readonly policyRevision: string;
  readonly magicAndMimeVerified: true;
  readonly structureVerified: true;
  readonly validatorRevision: string;
  // Produced by the existing preview subsystem or an explicitly registered restricted-text validator.
  readonly previewChecksComplete?: true;
  readonly textEncoding?: string;
}

type Validator = (file: Readonly<FileRevision>, signal: AbortSignal) => Promise<ValidationAttestation | null>;
type Detector = (file: Readonly<FileRevision>, signal: AbortSignal) => Promise<DetectedFormat | null>;

export interface CatalogEntry {
  readonly format: string;
  readonly mime: string;
  readonly policy: FilePolicy;
  readonly validate?: Validator;
  readonly permittedTextEncodings?: readonly string[];
}

export interface CatalogPurpose {
  readonly purpose: string;
  readonly workflow: Workflow;
  readonly maxBytes: number;
  readonly entries: readonly CatalogEntry[];
}

type Denial = 'UNKNOWN_PURPOSE' | 'INVALID_OBJECT' | 'SIZE_LIMIT' | 'UNAPPROVED_FORMAT' | 'CONTAINER_VALIDATION_UNAVAILABLE' |
  'MISSING_VALIDATOR' | 'TECHNICAL_VALIDATION_FAILED';
type Decision =
  | { policy: 'REJECT'; reason: Denial }
  | { policy: 'SCAN_REQUIRED' | 'PREVIEW_POLICY'; attestation: Readonly<ValidationAttestation> }
  | { policy: 'TEXT_SOURCE_RESTRICTED'; attestation: Readonly<ValidationAttestation>;
      preview: 'ESCAPED'; download: 'WARNED_ATTACHMENT'; execution: 'FORBIDDEN' };

const deny = (reason: Denial): Decision => ({ policy: 'REJECT', reason });
const formats = (row: Pick<DetectedFormat, 'format' | 'mime'>) => JSON.stringify([row.format, row.mime]);

export class FilePolicyService {
  private readonly purposes = new Map<string, { workflow: Workflow; maxBytes: number; entries: Map<string, CatalogEntry> }>();

  // The existing lesson workflow serves admitted objects as private octet-stream attachments.
  // Its technical policy is object integrity. Workflows with a format catalog use decide().
  static lessonAttachment(file: Readonly<FileRevision>, bytes: Buffer): 'SCAN_REQUIRED' | 'REJECT' {
    return file.fileId && file.objectVersion && Number.isSafeInteger(file.sizeBytes)
      && file.sizeBytes > 0 && file.sizeBytes <= learningFileMaxBytes && bytes.length === file.sizeBytes
      && createHash('sha256').update(bytes).digest('hex') === file.sha256
      ? 'SCAN_REQUIRED' : 'REJECT';
  }

  constructor(private readonly revision: string, catalog: readonly CatalogPurpose[], private readonly detect: Detector) {
    if (!revision.trim()) throw new Error('FilePolicy revision is required');
    for (const { purpose, workflow, maxBytes, entries } of catalog) {
      if (!purpose.trim() || this.purposes.has(purpose) || !Number.isSafeInteger(maxBytes) || maxBytes < 1
        || !['LEARNING_ORIGINAL', 'OTHER_ORIGINAL', 'PREVIEW_OCR'].includes(workflow)) throw new Error('Invalid FilePolicy purpose');
      const byFormat = new Map<string, CatalogEntry>();
      for (const entry of entries) {
        const key = formats(entry);
        if (!entry.format.trim() || !entry.mime.trim() || byFormat.has(key)
          || !['REJECT', 'PREVIEW_POLICY', 'SCAN_REQUIRED', 'TEXT_SOURCE_RESTRICTED'].includes(entry.policy)
          || (entry.policy !== 'REJECT' && (workflow === 'PREVIEW_OCR') !== (entry.policy === 'PREVIEW_POLICY'))) {
          throw new Error('Invalid FilePolicy entry');
        }
        byFormat.set(key, Object.freeze({ ...entry, permittedTextEncodings: [...(entry.permittedTextEncodings ?? [])] }));
      }
      this.purposes.set(purpose, { workflow, maxBytes, entries: byFormat });
    }
  }

  async decide(purpose: string, input: FileRevision, signal: AbortSignal): Promise<Decision> {
    const config = this.purposes.get(purpose);
    if (!config) return deny('UNKNOWN_PURPOSE');
    const file = Object.freeze({ ...input });
    if (!file.fileId || !file.objectVersion || !/^[a-f0-9]{64}$/u.test(file.sha256)
      || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 1) return deny('INVALID_OBJECT');
    const max = config.workflow === 'LEARNING_ORIGINAL' ? Math.min(config.maxBytes, learningFileMaxBytes) : config.maxBytes;
    if (file.sizeBytes > max) return deny('SIZE_LIMIT');
    try {
      signal.throwIfAborted();
      const observed = await this.detect(file, signal);
      if (!observed) return deny('UNAPPROVED_FORMAT');
      const detected = Object.freeze({ ...observed });
      const entry = config.entries.get(formats(detected));
      if (!entry || entry.policy === 'REJECT') return deny('UNAPPROVED_FORMAT');
      const fixturePackage = config.workflow === 'LEARNING_ORIGINAL' && entry.policy === 'SCAN_REQUIRED'
        && detected.structure === 'VALIDATED_OOXML' && ['docx','xlsx','pptx'].includes(detected.format);
      if (detected.structure !== 'SIMPLE' && !fixturePackage && !(entry.policy === 'PREVIEW_POLICY' && detected.structure === 'MEDIA_CONTAINER')) {
        return deny('CONTAINER_VALIDATION_UNAVAILABLE');
      }
      if (!entry.validate) return deny('MISSING_VALIDATOR');
      signal.throwIfAborted();
      const checked = await entry.validate(file, signal);
      signal.throwIfAborted();
      if (!checked || checked.fileId !== file.fileId || checked.objectVersion !== file.objectVersion
        || checked.sizeBytes !== file.sizeBytes || checked.sha256 !== file.sha256 || checked.purpose !== purpose
        || checked.policyRevision !== this.revision || !checked.validatorRevision?.trim()
        || checked.structureVerified !== true || checked.magicAndMimeVerified !== true
        || checked.format !== detected.format || checked.mime !== detected.mime || checked.structure !== detected.structure) {
        return deny('TECHNICAL_VALIDATION_FAILED');
      }
      const attestation = Object.freeze({ ...checked });
      if (entry.policy === 'PREVIEW_POLICY' && attestation.previewChecksComplete !== true) return deny('TECHNICAL_VALIDATION_FAILED');
      if (entry.policy === 'TEXT_SOURCE_RESTRICTED') {
        if (!attestation.textEncoding || !entry.permittedTextEncodings?.includes(attestation.textEncoding)) {
          return deny('TECHNICAL_VALIDATION_FAILED');
        }
        return { policy: entry.policy, attestation, preview: 'ESCAPED', download: 'WARNED_ATTACHMENT', execution: 'FORBIDDEN' };
      }
      return { policy: entry.policy, attestation };
    } catch { return deny('TECHNICAL_VALIDATION_FAILED'); }
  }
}
