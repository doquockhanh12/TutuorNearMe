import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_API_BASE_URL || 'http://127.0.0.1:5173';
if (new URL(baseURL).hostname !== '127.0.0.1') throw new Error('Local integration tests require loopback Vite');

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: ['local-api-integration.spec.js', 'local-api-lifecycle.spec.js', 'local-api-class-chat.spec.js', 'local-api-backend-driven.spec.js', 'local-api-auth-feedback.spec.js'],
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  retries: 0,
  reporter: 'list',
  outputDir: '../../artifacts/frontend-local-integration/playwright',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
});
