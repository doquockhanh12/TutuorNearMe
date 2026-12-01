import { createRequire } from 'node:module';
import { runIsolatedFileProcess } from '../../tutors/isolated-file-parser.js';
import { learningFileMaxBytes, type DetectedFormat } from './file-policy.js';
import { ooxmlWorker } from './fixture-ooxml-worker.js';
import { pdfWorker } from './fixture-pdf-worker.js';

const require = createRequire(import.meta.url);
const oo = 'application/vnd.openxmlformats-officedocument.';
export const learningFixtureFormats: readonly Readonly<DetectedFormat>[] = Object.freeze([
  { format: 'pdf', mime: 'application/pdf', structure: 'SIMPLE' },
  { format: 'docx', mime: oo + 'wordprocessingml.document', structure: 'VALIDATED_OOXML' },
  { format: 'xlsx', mime: oo + 'spreadsheetml.sheet', structure: 'VALIDATED_OOXML' },
  { format: 'pptx', mime: oo + 'presentationml.presentation', structure: 'VALIDATED_OOXML' },
].map(row => Object.freeze(row as DetectedFormat)));
const limits = { timeoutMs: 6000, maxRssBytes: 384 * 1024 * 1024, cpuSeconds: 5, maxOutputBytes: 256 };
let active = false;

// Isolated, opt-in candidate validation only. Unknown structures, unsupported features and unavailable parsers fail closed.
export async function validateLearningFixture(input: Buffer, signal: AbortSignal): Promise<DetectedFormat | null> {
  if (signal.aborted || !Buffer.isBuffer(input) || input.length < 4 || input.length > learningFileMaxBytes) return null;
  if (active) throw new Error('Document validator is busy');
  const pdf = input.subarray(0,5).equals(Buffer.from('%PDF-'));
  if (!pdf && input.readUInt32LE() !== 0x04034b50) return null;
  active = true;
  try {
    const bytes = Buffer.from(input);
    const result = pdf
      ? await runIsolatedFileProcess(process.execPath, ['--max-old-space-size=128','-e',pdfWorker,require.resolve('pdf-lib')], limits, bytes)
      : await runIsolatedFileProcess(process.platform === 'win32' ? 'python.exe' : 'python3',
        ['-I','-S','-c',ooxmlWorker], limits, bytes);
    if (signal.aborted || result.stdout === 'REJECT') return null;
    const format = learningFixtureFormats.find(row => row.format === result.stdout);
    if (!format) throw new Error('Document validator returned an unknown result');
    return format;
  } finally { active = false; }
}
