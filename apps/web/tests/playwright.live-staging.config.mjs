import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: ['**/e2e/live-v4-*.spec.js', '**/e2e/local-api-auth-feedback.spec.js', '**/v4/s1-live/auth-web-uid.spec.js'],
  fullyParallel: false,
  workers: 1,
  timeout: 300_000,
  retries: 0,
  preserveOutput: 'never',
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:47550',
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    launchOptions: {
      args: ['--disable-background-networking'],
      ...(process.env.S0_WEB_BROWSER ? { executablePath: process.env.S0_WEB_BROWSER } : {}),
    },
  },
});
