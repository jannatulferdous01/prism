/**
 * Shared test fixture. Staging sessions (web app and admin console) expire after roughly
 * 15–20 minutes, and a full run takes longer. Before each test, if the saved session file is
 * older than SESSION_MAX_AGE, sign in again and save a fresh one.
 * Use `import { test, expect } from '../fixtures'` instead of '@playwright/test'.
 */
import { test as base, expect, Browser } from '@playwright/test';
import fs from 'fs';
import { signIn } from './helpers/prism';
import { adminSignIn } from './helpers/admin';

const SESSION_MAX_AGE = 8 * 60_000;

async function refresh(browser: Browser, file: string) {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  if (/admin\.json$/.test(file)) await adminSignIn(page);
  else await signIn(page);
  await ctx.storageState({ path: file });
  await ctx.close();
}

export const test = base.extend({
  storageState: async ({ storageState, browser }, use) => {
    if (typeof storageState === 'string') {
      // Some admin tests also open a web-app browser, so keep both saved sessions fresh.
      for (const file of [storageState, 'playwright/.auth/user.json', 'playwright/.auth/admin.json']) {
        if (!fs.existsSync(file)) continue;
        if (Date.now() - fs.statSync(file).mtimeMs > SESSION_MAX_AGE) await refresh(browser, file);
      }
    }
    await use(storageState);
  },
});

export { expect };
