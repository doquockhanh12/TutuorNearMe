import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeRedirect } from '../src/features/auth/authUtils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const webSrc = path.resolve(here, '../src');

test('AUTH-NEW-LUCIAN: #015 and #444 ports keep MIT license headers, scoped CSS, dark theme, and reduced-motion', () => {
  const files = [
    { path: 'features/auth/AuthLucianRadioCards.jsx', license: '#015' },
    { path: 'features/auth/AuthLucianRadioCards.css', license: '#015', css: true, cls: '.u015' },
    { path: 'features/auth/AuthLucianStepper.jsx', license: '#444' },
    { path: 'features/auth/AuthLucianStepper.css', license: '#444', css: true, cls: '.u444' },
  ];

  for (const item of files) {
    const src = fs.readFileSync(path.join(webSrc, item.path), 'utf8');
    const firstLine = src.split(/\r?\n/)[0];
    assert.match(firstLine, new RegExp(`Lucian UX/UI Prompt ${item.license}.*MIT License`));
    if (item.css) {
      assert.match(src, /:root\[data-theme="dark"\]/);
      assert.match(src, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
      assert.doesNotMatch(src, /^\s*:root\s*\{/m, `${item.path} must keep tokens scoped inside ${item.cls}`);
    }
  }
});

test('AUTH-NEW-HYGIENE: 3 new auth pages avoid spec leaks, avoid Demo/Sandbox wallpaper, and wire routes safely', () => {
  const pages = [
    'features/auth/RegisterEntryPage.jsx',
    'features/auth/AuthRoleSelectPage.jsx',
    'features/auth/CreateSecondRolePage.jsx',
  ];

  for (const rel of pages) {
    const src = fs.readFileSync(path.join(webSrc, rel), 'utf8');
    const visibleSrc = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const forbidden of ['AUTH V5', 'API 4.', 'LC-AUD', 'TEST MONEY', 'SANDBOX']) {
      assert.equal(visibleSrc.toUpperCase().includes(forbidden), false, `${rel} must not expose ${forbidden}`);
    }
  }

  const appSrc = fs.readFileSync(path.join(webSrc, 'App.jsx'), 'utf8');
  for (const route of ['/register/start', '/auth/select-role', '/auth/create-role']) {
    assert.ok(appSrc.includes(`path="${route}"`), `App.jsx missing route ${route}`);
  }

  assert.equal(safeRedirect('/register/start'), null);
  assert.equal(safeRedirect('/auth/select-role'), null);
  assert.equal(safeRedirect('/auth/create-role'), null);
  assert.equal(safeRedirect('/tutor/dashboard'), '/tutor/dashboard');
});
