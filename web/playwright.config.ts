import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests: the built website against the REAL api.* functions on a LOCAL Supabase stack
 * (Docker, `npx supabase start`), signed in as synthetic personas. Never the live project.
 * Run with `npm run e2e` after `npm run e2e:prepare` (README "End-to-end tests").
 * The specs share one database and some follow on from each other, so they run one at a time.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'e2e-report' }]] : 'list',
  outputDir: 'e2e-results',
  use: {
    baseURL: 'http://127.0.0.1:4320',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Laptop width, so tasks open in the side drawer as most leaders see them.
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 900 }
  },
  webServer: {
    command: 'npx vite preview --outDir dist-e2e --host 127.0.0.1 --port 4320 --strictPort',
    url: 'http://127.0.0.1:4320',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000
  }
});
