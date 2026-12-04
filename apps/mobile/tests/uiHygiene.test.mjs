import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

function collectJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectJsFiles(full));
    } else if (/\.(js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const UI_FILES = [
  ...collectJsFiles(path.join(SRC_DIR, 'screens')),
  ...collectJsFiles(path.join(SRC_DIR, 'components')),
];

const FORBIDDEN_PATTERNS = [
  { name: 'Spec ID (API x.y)', re: /\bAPI\s+\d+\.\d+/i },
  { name: 'Audit code (LC-AUD-)', re: /\bLC-AUD-\d+/i },
  { name: 'Internal draft notice', re: /INTERNAL_DRAFT_NOTICE/ },
  { name: 'Raw CSPRNG copy', re: /\bCSPRNG\b/ },
  { name: 'Sandbox/TEST MONEY wallpaper', re: /\bTEST MONEY\b/i },
  { name: 'Legacy Botanical Teal hex', re: /#0F6E56/i },
  { name: 'Legacy cream surface hex', re: /#F6F5F0/i },
  { name: 'Raw bps unit in UI', re: /\b\d+\s*bps\b/i },
];

test('All rebuilt mobile screens and components obey Clean-As-You-Code UI Hygiene (0 spec leaks, 0 legacy teal)', () => {
  const violations = [];
  for (const file of UI_FILES) {
    if (file.endsWith('RegulaDiagnostics.jsx')) continue;
    const raw = fs.readFileSync(file, 'utf8');
    // Strip JS comments so code comments remain allowed if helpful
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.re.test(stripped)) {
        violations.push(`${path.relative(SRC_DIR, file)}: matched ${rule.name}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('TopAppBar CoralHeader never embeds a Demo Switcher button', () => {
  const coralLayout = fs.readFileSync(path.join(SRC_DIR, 'components/coral/CoralLayout.js'), 'utf8');
  const stripped = coralLayout.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/DemoAccountSwitcher|Demo Switcher|switchDemoRole/i.test(stripped), false);
});
