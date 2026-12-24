import { defineConfig, devices } from '@playwright/test';

const publicWeb = process.env.TWIGGY_PUBLIC_WEB;
if (publicWeb) {
  const url = new URL(publicWeb);
  if (url.protocol !== 'https:' || url.origin !== publicWeb)
    throw new Error('Use an HTTPS origin without a path or credentials.');
  process.env.TWIGGY_TEST_LIVE = '1';
  process.env.TWIGGY_TEST_WEATHER = '1';
}

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: publicWeb ? 240000 : 120000,
  expect: { timeout: publicWeb ? 40000 : 15000 },
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    actionTimeout: publicWeb ? 45000 : 12000,
    ...devices['Desktop Chrome'],
    baseURL: publicWeb || 'http://127.0.0.1:3210',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: publicWeb
    ? undefined
    : {
        command: 'npx --no-install tsx tests/e2e/start.ts',
        url: 'http://127.0.0.1:3210',
        timeout: 150000,
        reuseExistingServer: false,
      },
});
