/**
 * Payment section — UI and read-only cases only. Nothing is bought: no Buy button is clicked.
 * Sheets: "Stripe", "bKash In-App Payment".
 * Country: Prism reads the visitor's country from the `cf-ipcountry` header (Cloudflare), so the
 * tests set it to see local (BD) or international (GB) packages.
 * Cases that need a real card payment on the account (its reference, invoice, receipts) are not
 * here: the QA account has no card payments (GET /api/v1/me/payments is empty).
 */
import { test, expect } from '../fixtures';
import { Page, Browser } from '@playwright/test';
import { autoAcceptCookies, attachJson, attachShot, setAccountLanguage, BASE, uiTextLines } from '../helpers/prism';
import { AUTH_FILE } from '../../playwright.config';

const sev = (s: string) => ({ type: 'severity', description: s });
const stripe = { type: 'sheet', description: 'Stripe' };
const bkash = { type: 'sheet', description: 'bKash In-App Payment' };
const REF = 'QA-UNKNOWN-REF-001';

test.beforeEach(async ({ page }) => { await autoAcceptCookies(page); });

/** Opens /packages as if visiting from `country`. */
async function packagesFrom(browser: Browser, country: string) {
  const ctx = await browser.newContext({ storageState: AUTH_FILE, extraHTTPHeaders: { 'cf-ipcountry': country } });
  const page = await ctx.newPage();
  await autoAcceptCookies(page);
  await page.goto(BASE + '/packages');
  const region = page.getByRole('region', { name: 'Packages' });
  await expect(region.getByRole('heading').first()).toBeVisible();
  const cards: { name: string; text: string; buy: boolean; current: boolean }[] = [];
  for (const r of await region.getByRole('region').all()) {
    const text = (await r.innerText()).replace(/\s+/g, ' ');
    cards.push({ name: await r.getByRole('heading').first().innerText(), text, buy: await r.getByRole('button', { name: /^Buy/ }).isVisible().catch(() => false), current: /Current plan/i.test(text) });
  }
  return { ctx, page, cards };
}

/** Reads to / subject / body from the Gmail compose tab (Gmail may first bounce to Google sign-in with the compose URL in "continue"). */
async function gmailCompose(p: Page): Promise<{ to?: string | null; subject?: string | null; body?: string | null; url?: string }> {
  await p.waitForURL(/google\.com/, { timeout: 15_000 }).catch(() => {});
  let u = new URL(p.url());
  const cont = u.searchParams.get('continue');
  if (cont) u = new URL(cont);
  return { to: u.searchParams.get('to'), subject: u.searchParams.get('su'), body: u.searchParams.get('body'), url: u.toString().slice(0, 300) };
}

// ---------------------------------------------------------------- Which packages a visitor sees

test('TC-FUNCTIONAL-901 A card package shows a Buy button and the tax note', { annotation: [sev('High'), stripe] }, async ({ browser }, ti) => {
  const { ctx, page, cards } = await packagesFrom(browser, 'GB');
  await attachShot(page, ti, 'packages from GB');
  await attachJson(ti, 'card packages', cards);
  const card = cards.filter(c => /card/i.test(c.text) && !c.current);
  expect(card.length, 'an international card package is offered').toBeGreaterThan(0);
  for (const c of card) {
    expect.soft(c.buy, `${c.name} shows a Buy button`).toBeTruthy();
    expect.soft(c.text, `${c.name} shows the tax note`).toContain('Paid by card · tax added at checkout where it applies');
  }
  await ctx.close();
});

test('TC-FUNCTIONAL-902 Only local packages show when the visitor\'s country has local packages', { annotation: [sev('High'), stripe] }, async ({ browser }, ti) => {
  const { ctx, cards } = await packagesFrom(browser, 'BD');
  await attachJson(ti, 'packages from BD', cards);
  expect(cards.length).toBeGreaterThan(0);
  for (const c of cards) expect(c.text, `${c.name} is a local (bKash) package, not an international card one`).not.toMatch(/Paid (by|with) card/i);
  await ctx.close();
});

test('TC-FUNCTIONAL-903 International packages show when the visitor\'s country has no local packages', { annotation: [sev('High'), stripe] }, async ({ browser }, ti) => {
  const { ctx, cards } = await packagesFrom(browser, 'GB');
  await attachJson(ti, 'packages from GB', cards);
  expect(cards.length).toBeGreaterThan(0);
  for (const c of cards) expect(c.text, `${c.name} is paid by card through Stripe`).toMatch(/card/i);
  await ctx.close();
});

test('TC-FUNCTIONAL-906 The package the user already holds is marked Current plan', { annotation: [sev('Medium'), stripe,
  { type: 'note', description: 'The QA account holds Basic (an international card package), so it is checked from GB.' }] }, async ({ browser }, ti) => {
  const { ctx, cards } = await packagesFrom(browser, 'GB');
  await attachJson(ti, 'packages', cards.map(c => ({ name: c.name, current: c.current, buy: c.buy })));
  const basic = cards.find(c => c.name === 'Basic');
  expect(basic, 'the held package Basic is listed').toBeTruthy();
  expect(basic!.current, 'Basic is marked Current plan').toBeTruthy();
  expect(basic!.buy, 'no Buy button on the current plan').toBeFalsy();
  await ctx.close();
});

test('BKA-001 A Bangladesh visitor sees bKash packages in BDT and a UK visitor does not', { annotation: [sev('High'), bkash,
  { type: 'note', description: 'Country is set with the cf-ipcountry header instead of a VPN; uses the QA account (paid) instead of FREE-NEW.' }] }, async ({ browser }, ti) => {
  const bd = await packagesFrom(browser, 'BD');
  const gb = await packagesFrom(browser, 'GB');
  await attachJson(ti, 'packages', { BD: bd.cards, GB: gb.cards });
  expect(bd.cards.length).toBeGreaterThan(0);
  for (const c of bd.cards) { expect(c.text, `${c.name} (BD) is paid with bKash`).toMatch(/bKash/); expect(c.text, `${c.name} (BD) is priced in BDT`).toMatch(/৳|BDT/); }
  for (const c of gb.cards) expect(c.text, `${c.name} (GB) is not a bKash package`).not.toMatch(/bKash/);
  await bd.ctx.close(); await gb.ctx.close();
});

// ---------------------------------------------------------------- Manage billing

test('TC-FUNCTIONAL-920 The payments list shows newest first with all columns', { annotation: [sev('Medium'), stripe,
  { type: 'note', description: 'The account has 1 row, so "Show more" (needs 11+ card payments) cannot be checked.' }] }, async ({ page }, ti) => {
  await page.goto('/billing');
  const table = page.getByRole('table', { name: 'Billing history' });
  await expect(table).toBeVisible();
  const headers = (await table.getByRole('columnheader').allTextContents()).map(h => h.trim());
  const rows = await table.locator('tbody tr').allInnerTexts();
  await attachJson(ti, 'billing history', { headers, rows });
  const text = (headers.join(' ') + ' ' + rows.join(' ')).toLowerCase();
  for (const want of ['date', 'total']) expect(text, `shows ${want}`).toContain(want);
  expect.soft(text, 'shows Purchase or Renewal').toMatch(/purchase|renewal/);
  expect.soft(text, 'shows a status column').toMatch(/status|paid|succeeded|failed/);
  expect.soft(await table.getByRole('link', { name: /invoice/i }).count(), 'each card payment has View invoice').toBeGreaterThan(0);
});

test('TC-FUNCTIONAL-932 The Help button on Manage billing opens the support page', { annotation: [sev('Low'), stripe] }, async ({ page }) => {
  await page.goto('/billing');
  await page.getByRole('main').getByRole('link', { name: 'Help' }).click();
  await expect(page).toHaveURL(/\/support$/);
  await expect(page.getByRole('heading', { name: 'Need help with a payment?' })).toBeVisible();
});

// ---------------------------------------------------------------- Support page

test('TC-FUNCTIONAL-929 The support page without a reference shows no payment block', { annotation: [sev('Low'), stripe] }, async ({ page }, ti) => {
  await page.goto('/support');
  await expect(page.getByRole('heading', { name: 'Need help with a payment?' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your payment' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Check payment status' })).toHaveCount(0);
  const popup = page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null);
  await page.getByRole('button', { name: 'Email support' }).click();
  await page.getByText('Open in Gmail').click();
  const p = await popup;
  const mail = p ? await gmailCompose(p) : {};
  const subject = mail.subject ?? null;
  await attachJson(ti, 'email', mail);
  if (p) await p.close();
  expect(subject).toBe('Prism support');
});

test('TC-FUNCTIONAL-930 The support page lists the four common answers', { annotation: [sev('Low'), stripe] }, async ({ page }) => {
  await page.goto('/support');
  const qa = page.getByRole('region', { name: 'Common questions' });
  await expect(qa.getByRole('heading', { level: 3 })).toHaveText([
    /charged but my plan isn.t active/i, /charged twice/i, /invoice/i, /cancel/i,
  ]);
});

test('TC-FUNCTIONAL-927 The support page with a reference shows the payment block', { annotation: [sev('Low'), stripe,
  { type: 'partial', description: 'No card payment exists on the account, so an unknown reference is used: only the reference and Copy can be checked; package, amount, start date and status need a real payment.' }] }, async ({ page }, ti) => {
  await page.goto(`/support?payment=${REF}`);
  await expect(page.getByRole('heading', { name: 'Need help with a payment?' })).toBeVisible();
  const block = page.getByRole('region', { name: 'Your payment' });
  await expect(block).toContainText(REF);
  await expect(block.getByRole('button', { name: 'Copy' })).toBeVisible();
  await attachJson(ti, 'payment block', await block.innerText());
});

test('TC-FUNCTIONAL-928 Email support pre-fills the mail with the payment reference', { annotation: [sev('Low'), stripe,
  { type: 'partial', description: 'Checked through "Open in Gmail" with an unknown reference; package/amount/date need a real payment.' }] }, async ({ page }, ti) => {
  await page.goto(`/support?payment=${REF}`);
  const popup = page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null);
  await page.getByRole('button', { name: 'Email support' }).click();
  await page.getByText('Open in Gmail').click();
  const p = await popup;
  const mail = p ? await gmailCompose(p) : {};
  await attachJson(ti, 'email', mail);
  if (p) await p.close();
  expect(mail.subject).toBe(`Payment ${REF}`);
  expect(mail.body || '', 'body carries the reference').toContain(REF);
  ti.annotations.push({ type: 'to confirm', description: `Mail goes to ${mail.to}; the sheet says support@purno.com.` });
});

test('TC-FUNCTIONAL-931 Check payment status returns to the payment result page for the reference', { annotation: [sev('Low'), stripe] }, async ({ page }) => {
  await page.goto(`/support?payment=${REF}`);
  await page.getByRole('link', { name: 'Check payment status' }).click();
  await expect(page).toHaveURL(new RegExp(`/billing/success\\?payment=${REF}`));
});

test('TC-FUNCTIONAL-933 The Help & Support tab in Settings shows its rows and links', { annotation: [sev('Low'), stripe] }, async ({ page, context }, ti) => {
  await page.goto('/chat');
  await page.getByRole('complementary').getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const d = page.getByRole('dialog', { name: 'Settings' });
  await d.getByRole('navigation').getByRole('button', { name: 'Help & Support' }).click();
  const text = await d.innerText();
  await attachJson(ti, 'tab', text.slice(text.indexOf('Help & Support')));
  for (const row of ['Contact support', 'Email us', 'Terms of Service', 'Privacy Policy', 'App version']) expect(text).toContain(row);
  // View opens the document in a new tab.
  for (const [i, doc] of [[0, /\/terms/], [1, /\/privacy/]] as const) {
    const tab = context.waitForEvent('page', { timeout: 10_000 });
    await d.getByRole('button', { name: 'View' }).nth(i).click();
    const t = await tab; await t.waitForLoadState();
    expect(t.url()).toMatch(doc);
    await t.close();
  }
  // Open goes to /support and closes Settings.
  await d.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/support/);
  await expect(d).toBeHidden();
  ti.annotations.push({ type: 'to confirm', description: 'The tab shows support@purno.com.bd; the sheet says support@purno.com.' });
});

test('TC-UIUX-902 The support page and the Help & Support tab show in Bangla', { annotation: [sev('Low'), stripe] }, async ({ page }, ti) => {
  try {
    await setAccountLanguage(page, 'en');
    await page.goto('/support');
    const en = await uiTextLines(page, 'main');
    await setAccountLanguage(page, 'bn');
    await page.goto('/support');
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    const bn = await uiTextLines(page, 'main');
    const leftovers = bn.filter(t => en.includes(t) && /[A-Za-z]{4,}/.test(t) && !/@|Prism|Messenger|Facebook|^\d/.test(t));
    await attachJson(ti, 'English left on the Bangla support page', leftovers);
    expect(leftovers).toEqual([]);
  } finally { await setAccountLanguage(page, 'en'); }
});

// ---------------------------------------------------------------- Payment result page (unknown reference)

test('TC-NEGATIVE-908 The result page for an unknown reference shows the not-found message', { annotation: [sev('Medium'), stripe] }, async ({ page }, ti) => {
  test.setTimeout(240_000);
  const api: number[] = [];
  page.on('response', r => { if (r.url().includes(`/api/v1/me/payments/${'DOES-NOT-EXIST'}`)) api.push(r.status()); });
  await page.goto('/billing/success?payment=DOES-NOT-EXIST');
  const found = await page.getByText("We couldn't find this payment.").waitFor({ timeout: 150_000 }).then(() => true).catch(() => false);
  const shown = (await page.getByRole('main').innerText()).replace(/\s+/g, ' ');
  await attachShot(page, ti, 'after 2.5 minutes');
  await attachJson(ti, 'result', { shown, apiStatuses: [...new Set(api)], polls: api.length });
  expect(found, `page shows "We couldn't find this payment." (API answered ${[...new Set(api)].join(',')})`).toBeTruthy();
  await expect(page.getByRole('link', { name: 'Manage billing' }).or(page.getByRole('button', { name: 'Manage billing' })).first()).toBeVisible();
});

test('TC-EDGE-909 The result page shows the spinner and checks every 2 seconds in the first 20 seconds', { annotation: [sev('Low'), stripe,
  { type: 'note', description: 'No pending card payment exists, so an unknown reference (which the page also treats as pending) is used.' }] }, async ({ page }, ti) => {
  const times: number[] = [];
  const t0 = Date.now();
  page.on('request', r => { if (r.url().includes(`/api/v1/me/payments/${REF}`)) times.push(Date.now() - t0); });
  await page.goto(`/billing/success?payment=${REF}`);
  await expect(page.getByRole('heading', { name: 'Confirming your payment…' })).toBeVisible();
  await page.waitForTimeout(20_000);
  const inFirst20 = times.filter(t => t <= 21_000);
  const gaps = inFirst20.slice(1).map((t, i) => t - inFirst20[i]);
  await attachJson(ti, 'polling', { requestTimesMs: inFirst20, gapsMs: gaps });
  expect(inFirst20.length, 'about 10 checks in 20 seconds').toBeGreaterThanOrEqual(8);
  for (const g of gaps) expect(g, 'checks about every 2 seconds').toBeLessThanOrEqual(3500);
});

test('TC-EDGE-907 The result page shows the long-wait text after 20 seconds', { annotation: [sev('Medium'), stripe,
  { type: 'note', description: 'Unknown reference used (no pending payment exists).' }] }, async ({ page }) => {
  await page.goto(`/billing/success?payment=${REF}`);
  await expect(page.getByText("Still confirming — this can take a minute. It's safe to close this page; we'll notify you.")).toBeVisible({ timeout: 40_000 });
});

test('TC-EDGE-908 After 2 minutes the page shows the waiting state, the reference and Contact support (TC-FUNCTIONAL-926 continues from here)', { annotation: [sev('Medium'), stripe,
  { type: 'note', description: 'Unknown reference used (no pending payment exists).' }] }, async ({ page }, ti) => {
  test.setTimeout(240_000);
  await page.goto(`/billing/success?payment=${REF}`);
  await expect(page.getByText("We're still waiting for your bank.")).toBeVisible({ timeout: 150_000 });
  await expect(page.getByRole('main')).toContainText(`Your reference: ${REF}`);
  const contact = page.getByRole('main').getByRole('link', { name: 'Contact support' }).or(page.getByRole('main').getByRole('button', { name: 'Contact support' })).first();
  await expect(contact).toBeVisible();
  // TC-FUNCTIONAL-926: Contact support opens /support with the reference and Back returns.
  await contact.click();
  await expect(page).toHaveURL(new RegExp(`/support\\?payment=${REF}`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/billing/success\\?payment=${REF}`));
  ti.annotations.push({ type: 'covers', description: 'TC-FUNCTIONAL-926' });
});
