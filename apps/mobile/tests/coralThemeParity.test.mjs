import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const WEB_TOKENS_CSS = fs.readFileSync(path.join(ROOT, 'apps/web/src/styles/tokens.css'), 'utf8');
const MOBILE_TOKENS_JS = fs.readFileSync(path.join(ROOT, 'apps/mobile/src/theme/tokens.js'), 'utf8');

function extractLightColors() {
  const match = MOBILE_TOKENS_JS.match(/export const LIGHT_COLORS = Object\.freeze\(\{([\s\S]*?)\}\);/);
  assert.ok(match, 'LIGHT_COLORS must exist in mobile tokens.js');
  return match[1];
}

function extractDarkColors() {
  const match = MOBILE_TOKENS_JS.match(/export const DARK_COLORS = Object\.freeze\(\{([\s\S]*?)\}\);/);
  assert.ok(match, 'DARK_COLORS must exist in mobile tokens.js');
  return match[1];
}

test('Mobile LIGHT_COLORS hex palette matches upgraded Web Coral Bloom tokens.css 1:1', () => {
  const light = extractLightColors();
  const expectedLight = {
    canvas: '#FAF8F6',
    surface: '#FFFFFF',
    borderCoral: '#F2DCD6',
    inkPrimary: '#18213B',
    brand: '#D83D2E',
    brandCoral: '#F26457',
    brandTint: '#FFF0ED',
    lime: '#58CC02',
    sky: '#1CB0F6',
    purple: '#962FBF',
    sun: '#FEDA75',
  };
  for (const [key, hex] of Object.entries(expectedLight)) {
    assert.ok(light.includes(`'${hex}'`), `Mobile LIGHT_COLORS.${key} must be ${hex}`);
    assert.ok(WEB_TOKENS_CSS.toUpperCase().includes(hex), `Web tokens.css must contain ${hex}`);
  }
});

test('Mobile DARK_COLORS hex palette matches upgraded Web Warm Obsidian dark mode tokens 1:1', () => {
  const dark = extractDarkColors();
  const expectedDark = {
    canvas: '#0D131F',
    surface: '#151D2E',
    border: '#263248',
    inkPrimary: '#F8FAFC',
    brand: '#F26457',
  };
  for (const [key, hex] of Object.entries(expectedDark)) {
    assert.ok(dark.includes(`'${hex}'`), `Mobile DARK_COLORS.${key} must be ${hex}`);
    assert.ok(WEB_TOKENS_CSS.toUpperCase().includes(hex), `Web dark tokens.css must contain ${hex}`);
  }
});
