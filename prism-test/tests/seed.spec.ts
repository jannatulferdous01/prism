/**
 * Seed test for the Playwright agents (planner, generator, healer).
 * The agents run this first to get a browser ready: signed in to Prism staging as the QA user,
 * cookie bar accepted, app in English, on /chat. Credentials come from .env.
 *
 * Generated tests should start from the same state: use the 'chromium' project (saved sign-in)
 * and import { test, expect } from './fixtures' (or '../fixtures') so the session is refreshed.
 */
import { test, expect } from './fixtures';
import { autoAcceptCookies, signIn, setAccountLanguage } from './helpers/prism';

test.describe('Prism web app', () => {
  test('seed', async ({ page }) => {
    await autoAcceptCookies(page);
    await page.goto('/chat');
    // If the saved session has expired, sign in again through the login form.
    if (!/\/chat/.test(page.url()) || await page.locator('input[type="password"]').isVisible().catch(() => false)) {
      await signIn(page);
    }
    await setAccountLanguage(page, 'en');
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
    // generate code here.
  });
});
