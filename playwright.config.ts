import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 120000,
  expect: { timeout: 15000 },
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    actionTimeout: 12000,
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:3210',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'npx --no-install tsx tests/e2e/start.ts',
    url: 'http://127.0.0.1:3210',
    timeout: 150000,
    reuseExistingServer: false,
  },
});
