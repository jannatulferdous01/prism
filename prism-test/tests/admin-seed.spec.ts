/**
 * Seed test for the Playwright agents when working on the ADMIN CONSOLE.
 * Runs in the 'admin' project: signed in as the staging Super Admin, on the Dashboard.
 * Tell the agent to use this seed (tests/admin-seed.spec.ts) for console tests.
 */
import { test, expect } from './fixtures';
import { adminSignIn } from './helpers/admin';

test.describe('Prism admin console', () => {
  test('seed', async ({ page }) => {
    await page.goto('/dashboard');
    if (await page.locator('input[type="password"]').isVisible().catch(() => false)) await adminSignIn(page);
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
    // generate code here.
  });
});
