import { test as setup, expect } from '@playwright/test';
import { ADMIN_AUTH_FILE } from '../playwright.config';
import { adminSignIn } from './helpers/admin';

setup('sign in to the Prism admin console', async ({ page }) => {
  await adminSignIn(page);
  await expect(page).toHaveURL(/\/dashboard/);
  await page.context().storageState({ path: ADMIN_AUTH_FILE });
});
