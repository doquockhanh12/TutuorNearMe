export default {
  testDir: '../../e2e',
  testMatch: ['live-v4-e01.spec.js', 'live-v4-e02.spec.js'],
  outputDir: '../../../../../tmp/s1-live-backend/playwright',
  preserveOutput: 'never',
  reporter: 'list',
  timeout: 180_000,
  workers: 1,
  use: {
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    launchOptions: { args: ['--disable-background-networking'] },
  },
};
