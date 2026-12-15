import { randomUUID } from 'node:crypto';
import { mkdirSync, appendFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function reporterArgs() {
  if (!process.env.TNM_REPORT_DIR) return [];
  return ['--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=' + import.meta.url, '--test-reporter-destination=stdout'];
}

// Never persist raw stdout, errors, environment variables, stack traces or test payloads.
export default async function* report(events) {
  const dir = process.env.TNM_REPORT_DIR;
  mkdirSync(dir, { recursive: true });
  const output = join(dir, 'node-' + randomUUID() + '.jsonl');
  for await (const { type, data } of events) {
    if (!['test:pass', 'test:fail'].includes(type) || data.details?.type === 'suite') continue;
    const file = relative(root, data.file || '').replaceAll('\\', '/');
    const status = data.skip || data.todo ? 'skipped' : type === 'test:pass' ? 'passed' : 'failed';
    appendFileSync(output, JSON.stringify({ file, name: data.name, status, ms: data.details?.duration_ms || 0 }) + '\n');
  }
}
