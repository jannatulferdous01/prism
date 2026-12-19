import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';

// Credentials and the base URLs live in .env (kept out of git).
dotenv.config({ path: path.resolve(__dirname, '.env') });

export const AUTH_FILE = path.join(__dirname, 'playwright/.auth/user.json');
export const ADMIN_AUTH_FILE = path.join(__dirname, 'playwright/.auth/admin.json');

// Tests tagged @ai send real AI messages (they cost tokens). They are skipped
// unless you ask for them:  RUN_AI=1 npx playwright test --grep @ai
const RUN_AI = !!process.env.RUN_AI;
// The sign-in lockout cases lock the test account for a while, so they run in a
// separate, final pass:  node scripts/run-regression.mjs  does both passes.
const LOCKOUT = !!process.env.RUN_LOCKOUT;
const OUT = LOCKOUT ? 'reports/lockout' : 'reports';

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',
  // All tests share ONE staging account (and one admin), so they run one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  grepInvert: RUN_AI ? undefined : /@ai/,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: `${OUT}/html` }],
    ['json', { outputFile: `${OUT}/results.json` }],
  ],
  use: {
    baseURL: process.env.PRISM_BASE_URL || 'https://st-app.useprismai.com',
    screenshot: 'on',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },

  projects: LOCKOUT
    ? [{ name: 'lockout', use: { ...devices['Desktop Chrome'] }, testMatch: /lockout.spec.ts/ }]
    : [
        // Log in once and save the sessions for the other tests.
        { name: 'setup', testMatch: /auth.setup.ts/ },
        { name: 'admin-setup', testMatch: /admin.setup.ts/ },
        {
          // Web app tests, signed in as the test user.
          name: 'chromium',
          use: { ...devices['Desktop Chrome'], storageState: AUTH_FILE },
          dependencies: ['setup'],
          testIgnore: /example.spec.ts|seed.spec.ts|admin-.*.spec.ts|lockout.spec.ts|admin.setup.ts/,
        },
        {
          // Admin console tests, signed in as the admin.
          name: 'admin',
          use: { ...devices['Desktop Chrome'], baseURL: process.env.PRISM_ADMIN_URL, storageState: ADMIN_AUTH_FILE },
          dependencies: ['admin-setup', 'setup'],
          testMatch: /admin-.*.spec.ts/,
        },
      ],
});
