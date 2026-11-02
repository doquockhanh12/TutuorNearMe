/**
 * TutorNearMe web route compatibility gate.
 * Checks static route declarations against the frozen pre-redesign inventory.
 * Does NOT claim functionality parity: Playwright + API checks remain mandatory.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const baselineFile = join(root, 'docs/design/WEB_REDESIGN_ROUTE_BASELINE.json');
const appFile = join(root, 'apps/web/src/App.jsx');
const report = { title: 'TutorNearMe — route preservation gate', baselineFile, checkedAt: new Date().toISOString() };

if (!existsSync(baselineFile) || !existsSync(appFile)) {
  console.error('Missing baseline route inventory or current App.jsx; stop, do not assume success.');
  process.exit(2);
}

const baseline = JSON.parse(readFileSync(baselineFile, 'utf8'));
const source = readFileSync(appFile, 'utf8');
const current = new Set([...source.matchAll(/<Route\s+path="([^"]+)"/g)].map(x => x[1]).filter(p => p !== '*'));
const missing = baseline.routes.filter(p => !current.has(p));
const added = [...current].filter(p => !baseline.routes.includes(p)).sort();

report.baselineRouteCount = baseline.routes.length;
report.currentRouteCount = current.size;
report.missingRoutes = missing;
report.addedRoutes = added;
report.staticRouteParity = missing.length === 0;
report.warning = 'Static JSX route presence is NOT proof of enabled functionality, API correctness, navigation or RBAC. Use the E2E suites described in FEATURE_PRESERVATION.md. If routing architecture changes, update this checker without dropping preserved URLs.';

const protectedExamples = [
  'apps/web/src/features/scheduling/WeeklyTimeline.jsx',
  'apps/web/src/features/scheduling/timelineGeometry.js',
  'apps/web/src/features/scheduling/weeklySchedule.js',
  'apps/web/src/features/learner/LearnerPostClass.jsx',
  'apps/web/src/features/tutor/TutorPostClass.jsx',
  'apps/web/src/design-system/iconRegistry.js',
];
report.currentReferenceFiles = Object.fromEntries(protectedExamples.map(p => [p, existsSync(join(root, p))]));
console.log(JSON.stringify(report, null, 2));
process.exit(missing.length ? 1 : 0);
