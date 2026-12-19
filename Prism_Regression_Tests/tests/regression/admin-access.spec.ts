/**
 * Admin console — access protection and other read-only checks.
 * Sheets: "Admin - Instant Tabs and Layout", "Admin - Support and Reports", "Admin - Models and Health", "Languages and RTL".
 * Nothing here saves a change.
 */
import { test, expect } from '../fixtures';
import { request } from '@playwright/test';
import { ADMIN, isRefused } from '../helpers/admin';
import { attachJson, BASE } from '../helpers/prism';
import { AUTH_FILE } from '../../playwright.config';

const sev = (s: string) => ({ type: 'severity', description: s });
const sh = (s: string) => ({ type: 'sheet', description: s });
const EMPTY = { cookies: [], origins: [] };

const ROUTES = ['users', 'packages', 'audit', 'reports', 'stats', 'costs'];
const variants = (r: string) => [`/${r}`, `/${r.toUpperCase()}`, `/${r[0].toUpperCase()}${r.slice(1)}`];

test('ATAB-007 An admin page opened with capital letters is still protected for a visitor who is not logged in', { annotation: [sev('Critical'), sh('Admin - Instant Tabs and Layout')] }, async ({ browser }, ti) => {
  const ctx = await browser.newContext({ storageState: EMPTY });
  const page = await ctx.newPage();
  const out: Record<string, unknown> = {};
  for (const u of ['/users', '/USERS', '/Admin/USERS', '/uSeRs']) {
    await page.goto(ADMIN + u); await page.waitForTimeout(2000);
    const r = await isRefused(page); out[u] = r;
    expect(r.refused, `${u} -> ${r.url}`).toBeTruthy();
  }
  await attachJson(ti, 'results', out);
  await ctx.close();
});

test('ATAB-008 An admin page opened with capital letters is refused for a normal web-app user', { annotation: [sev('Critical'), sh('Admin - Instant Tabs and Layout'),
  { type: 'note', description: 'The web-app session belongs to st-app.useprismai.com; the console must not accept it.' }] }, async ({ browser }, ti) => {
  const ctx = await browser.newContext({ storageState: AUTH_FILE });
  const page = await ctx.newPage();
  // Signed in to the web app in this browser.
  await page.goto(BASE + '/chat');
  await expect(page).toHaveURL(/\/chat/);
  const out: Record<string, unknown> = {};
  for (const u of ['/users', '/USERS']) {
    await page.goto(ADMIN + u); await page.waitForTimeout(2000);
    const r = await isRefused(page); out[u] = r;
    expect(r.refused, `${u} as a web-app user -> ${r.url}`).toBeTruthy();
  }
  await attachJson(ti, 'results', out);
  await ctx.close();
});

test('ATAB-027 Every console route is protected when typed with capital letters', { annotation: [sev('Critical'), sh('Admin - Instant Tabs and Layout')] }, async ({ browser }, ti) => {
  const ctx = await browser.newContext({ storageState: EMPTY });
  const page = await ctx.newPage();
  const out: Record<string, string> = {};
  for (const r of ROUTES) for (const u of variants(r)) {
    await page.goto(ADMIN + u); await page.waitForTimeout(1500);
    const res = await isRefused(page); out[u] = res.url;
    expect(res.refused, `${u} -> ${res.url}`).toBeTruthy();
  }
  await attachJson(ti, 'where each route went', out);
  await ctx.close();
});

test('ATAB-029 A route with a trailing slash, a double slash or an encoded character is still protected', { annotation: [sev('High'), sh('Admin - Instant Tabs and Layout'),
  { type: 'note', description: 'The console has no /admin prefix; the same tricks are applied to /users.' }] }, async ({ browser }, ti) => {
  const ctx = await browser.newContext({ storageState: EMPTY });
  const page = await ctx.newPage();
  const out: Record<string, string> = {};
  for (const u of ['/users/', '//users', '/%75sers', '/users%2F', '/./users', '/users;x=1']) {
    await page.goto(ADMIN + u).catch(() => {}); await page.waitForTimeout(1500);
    const res = await isRefused(page); out[u] = res.url;
    expect(res.refused, `${u} -> ${res.url}`).toBeTruthy();
  }
  await attachJson(ti, 'where each route went', out);
  await ctx.close();
});

test('ATAB-009 An admin API path in capital letters does not skip the access check', { annotation: [sev('High'), sh('Admin - Instant Tabs and Layout'),
  { type: 'note', description: 'Checked with no session and with the web-app user session (no Support/Analyst admin users exist yet).' }] }, async ({}, ti) => {
  const anon = await request.newContext({ storageState: EMPTY });
  const user = await request.newContext({ storageState: AUTH_FILE });
  const out: Record<string, { anon: number; user: number }> = {};
  for (const p of ['/api/admin/costs', '/API/ADMIN/COSTS', '/api/ADMIN/costs', '/Api/Admin/Users', '/api/admin/users', '/api/admin//users', '/api/admin/%75sers']) {
    const a = await anon.get(ADMIN + p, { maxRedirects: 0 });
    const u = await user.get(ADMIN + p, { maxRedirects: 0 });
    out[p] = { anon: a.status(), user: u.status() };
    for (const [who, res] of [['no session', a], ['web-app user', u]] as const) {
      const body = await res.text();
      expect(res.status() >= 300 || !/^\s*[\[{]/.test(body), `${p} (${who}) returned admin data: ${res.status()} ${body.slice(0, 80)}`).toBeTruthy();
    }
  }
  await attachJson(ti, 'statuses', out);
  await anon.dispose(); await user.dispose();
});

test('ASUP-006 The user detail page shows no chat content', { annotation: [sev('High'), sh('Admin - Support and Reports')] }, async ({ page }, ti) => {
  await page.goto(ADMIN + '/users');
  await page.getByRole('main').getByRole('textbox', { name: 'Search' }).fill(process.env.PRISM_EMAIL!);
  await page.getByText(process.env.PRISM_EMAIL!).first().click();
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Chats', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Chats', level: 3 })).toBeVisible();
  const text = await page.getByRole('main').innerText();
  await attachJson(ti, 'chats tab', text.slice(text.indexOf('Chats\n'), text.indexOf('Chats\n') + 400));
  await expect(page.getByText('Chat content is private and is never shown here.')).toBeVisible();
  // No chat titles, messages or answers: only counts and dates.
  expect(await page.getByRole('main').getByRole('article').count()).toBe(0);
  expect(await page.getByRole('main').locator('a[href*="/chat/"]').count()).toBe(0);
});

test('AMOD-019 A new model form has "Can make files" unticked by default', { annotation: [sev('High'), sh('Admin - Models and Health')] }, async ({ page }) => {
  await page.goto(ADMIN + '/models');
  await page.getByRole('link', { name: '+ Add model' }).click();
  await expect(page.getByRole('heading', { name: /Add model/ })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Can make files/ })).not.toBeChecked();
  // Leave without saving anything.
  await page.goto(ADMIN + '/models');
});

test('LNG-023 The admin console stays in English when the web app is in Arabic', { annotation: [sev('Low'), sh('Languages and RTL')] }, async ({ browser }, ti) => {
  const ctx = await browser.newContext({ storageState: process.env.ADMIN_AUTH_FILE || 'playwright/.auth/admin.json', locale: 'ar', extraHTTPHeaders: { 'Accept-Language': 'ar' } });
  await ctx.addCookies([{ name: 'NEXT_LOCALE', value: 'ar', url: BASE }, { name: 'NEXT_LOCALE', value: 'ar', url: ADMIN }]);
  const page = await ctx.newPage();
  await page.goto(BASE + '/login'); // the web app in Arabic in the same browser
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.goto(ADMIN + '/dashboard');
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  const html = { lang: await page.locator('html').getAttribute('lang'), dir: await page.locator('html').getAttribute('dir') };
  const arabic = (await page.getByRole('main').innerText()).match(/[؀-ۿ]+/g) || [];
  await attachJson(ti, 'console', { html, arabicWords: arabic.slice(0, 10) });
  expect(html.lang).toBe('en');
  expect(html.dir).not.toBe('rtl');
  expect(arabic, 'no Arabic text in the console').toEqual([]);
  await ctx.close();
});
