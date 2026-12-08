import live from '../s1-live/playwright.config.mjs';

export default {
  ...live,
  testMatch: ['live-v4-e03.spec.js', 'live-v4-e04.spec.js'],
  outputDir: '../../../../../tmp/s2-live-backend/playwright',
  use: { ...live.use, viewport: { width: 1440, height: 900 } },
};
