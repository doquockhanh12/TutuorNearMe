import live from './playwright.config.mjs';

export default { ...live, testDir: '.', testMatch: 'auth-web-uid.spec.js', timeout: 180_000 };
