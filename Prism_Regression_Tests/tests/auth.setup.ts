import { test as setup, expect } from '@playwright/test';
import { AUTH_FILE } from '../playwright.config';
import { signIn, setAccountLanguage } from './helpers/prism';

setup('sign in to Prism staging', async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/chat/);
  // Start every run from English.
  await setAccountLanguage(page, 'en');
  await page.context().storageState({ path: AUTH_FILE });
});
