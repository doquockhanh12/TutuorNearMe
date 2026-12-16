import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:5174';

export default defineConfig({
  testDir: './tests/e2e',
  testIgnore: ['**/local-api-*.spec.js', '**/live-v4-*.spec.js'],
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: process.env.CI && process.env.SUITE?.startsWith('demo-')
      ? 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5174 --strictPort --mode demo'
      : 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort --mode demo',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
