import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalPublicContent } from '../src/data/canonicalDemoData.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const webSrc = path.resolve(dirname, '../src');

test('canonicalPublicContent.publicRequests supplies complete metadata for TutorLanding filters and detail modal', () => {
  assert.equal(canonicalPublicContent.publicRequests.length, 8);
  for (const item of canonicalPublicContent.publicRequests) {
    assert.ok(item.id, 'request must have id');
    assert.ok(item.title && item.subject && item.area, 'request must have title/subject/area');
    assert.ok(typeof item.distanceKm === 'number', `request ${item.id} must have numeric distanceKm`);
    assert.ok(['Tại nhà', 'Online'].includes(item.format), `request ${item.id} must have valid format`);
    assert.ok(item.location && item.schedule && item.requirements && item.learner, `request ${item.id} must have rich detail copy`);
    assert.ok(item.fee > 0, `request ${item.id} must have positive fee`);
  }
});

test('Nouva V4.1 components and styles are present and ThemeContext uses DayNightSwitch globally', () => {
  const requiredFiles = [
    'review/DayNightSwitch.jsx',
    'review/CinematicScene.jsx',
    'review/nouva-v4.css',
    'features/public/RoleSelectModal.jsx',
  ];
  for (const rel of requiredFiles) {
    assert.equal(fs.existsSync(path.join(webSrc, rel)), true, `Missing ${rel}`);
  }

  const themeContext = fs.readFileSync(path.join(webSrc, 'features/theme/ThemeContext.jsx'), 'utf8');
  assert.match(themeContext, /DayNightSwitch/);
  assert.match(themeContext, /return <DayNightSwitch/);
  assert.match(themeContext, /THEME_STORAGE_KEY/);

  const mainJsx = fs.readFileSync(path.join(webSrc, 'main.jsx'), 'utf8');
  assert.match(mainJsx, /import '\.\/review\/nouva-v4\.css'/);
});

test('PublicChrome footer uses full SPA routes without bare fragment dead ends and LearnerLanding avoids simulated map', () => {
  const chrome = fs.readFileSync(path.join(webSrc, 'features/public/PublicChrome.jsx'), 'utf8');
  assert.doesNotMatch(chrome, /to="#opportunities"/);
  assert.doesNotMatch(chrome, /href="#footer"/);
  assert.match(chrome, /to="\/tutor#opportunities"/);
  assert.match(chrome, /to="\/tutor#income"/);
  assert.match(chrome, /to="\/help"/);
  assert.match(chrome, /to="\/appeals"/);

  const learnerLanding = fs.readFileSync(path.join(webSrc, 'features/public/LearnerLanding.jsx'), 'utf8');
  assert.doesNotMatch(learnerLanding, /MapPreview/);
  assert.match(learnerLanding, /public-area-explorer/);
});
