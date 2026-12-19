import { Page, Locator, expect } from '@playwright/test';

export const ADMIN = process.env.PRISM_ADMIN_URL || 'https://console-st.useprismai.com';

/** Signs in to the admin console through its login form. */
export async function adminSignIn(page: Page) {
  await page.goto(ADMIN + '/');
  await page.locator('input[type="email"], input[name="email"], input[autocomplete="username"], input[type="text"]').first()
    .fill(process.env.PRISM_ADMIN_EMAIL!);
  await page.locator('input[type="password"]').fill(process.env.PRISM_ADMIN_PASSWORD!);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/dashboard/, { timeout: 45_000 });
}

/** True when the page is the console sign-in page (or an access-denied page) and shows no admin data. */
export async function isRefused(page: Page) {
  const url = page.url();
  const login = await page.locator('input[type="password"]').isVisible().catch(() => false);
  const denied = await page.getByText(/sign in|log in|not found|404|access denied|don.t have access|forbidden/i).first().isVisible().catch(() => false);
  const adminNav = await page.getByRole('navigation').getByRole('link', { name: 'Users & support' }).isVisible().catch(() => false);
  return { refused: (login || denied) && !adminNav, url, login, denied, adminNav };
}

/** Parses "908K", "1.06M", "121,999", "$1.09", "6.2%" into a number. */
export function num(s: string | null | undefined): number {
  if (!s) return NaN;
  const m = s.replace(/,/g, '').match(/-?\d+(\.\d+)?\s*([KMB])?/i);
  if (!m) return NaN;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase() as 'K' | 'M' | 'B'] || 1;
  return parseFloat(m[0]) * mult;
}

/** Clicks a period preset ("Today", "Last 7 days", ...) and waits for the figures to reload. */
export async function choosePeriod(page: Page, name: string) {
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('group', { name: 'Period' }).getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
}

/** Sets a custom From / To date range (YYYY-MM-DD). */
export async function customRange(page: Page, from: string, to: string) {
  await page.getByRole('textbox', { name: 'Period — From' }).fill(from);
  await page.getByRole('textbox', { name: 'Period — To' }).fill(to);
  await page.getByRole('textbox', { name: 'Period — To' }).press('Enter');
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(2000);
}

/** The "Day total" rows of the Token usage day-by-day table. */
export function dayTotalRows(page: Page): Locator {
  return page.getByRole('table', { name: 'Tokens used, day by day' }).getByRole('row').filter({ hasText: 'Day total' });
}

/** Sum of the "Total tokens" column (8th cell) of the Day total rows on the current page. */
export async function sumDayTotals(page: Page) {
  const rows = await dayTotalRows(page).all();
  let sum = 0;
  for (const r of rows) sum += num(await r.getByRole('cell').nth(7).innerText());
  return { sum, days: rows.length };
}

/** Date helpers in YYYY-MM-DD (Asia/Dhaka, the console's clock). */
export function ymd(daysAgo = 0) {
  const d = new Date(Date.now() + 6 * 3600_000 - daysAgo * 86400_000);
  return d.toISOString().slice(0, 10);
}
