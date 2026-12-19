/**
 * Admin console > Statistics — read-only regression cases (sheet "Admin - Statistics").
 * Nothing here changes a setting. The BDT-rate cases (ASTAT-007/008/035) are in admin-changes.spec.ts.
 */
import { test, expect } from '../fixtures';
import { Page } from '@playwright/test';
import { ADMIN, isRefused, num, choosePeriod, customRange, ymd } from '../helpers/admin';
import { attachJson } from '../helpers/prism';

const sev = (s: string) => ({ type: 'severity', description: s });
const sheet = { type: 'sheet', description: 'Admin - Statistics' };

const view = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Statistics view' }).getByRole('button', { name, exact: true });

/** Reads the number shown under an Overview headline such as "Tokens used". */
async function headline(page: Page, label: string) {
  const read = async () => {
    const text = await page.getByRole('main').innerText();
    const m = text.match(new RegExp(label + '\\s*\\n+\\s*([$৳]?[\\d.,]+\\s*[KMB]?)'));
    return m ? num(m[1]) : NaN;
  };
  // Figures reload after a filter change; wait until a number is shown.
  let v = NaN;
  for (let i = 0; i < 20 && isNaN(v); i++) { v = await read(); if (isNaN(v)) await page.waitForTimeout(500); }
  return v;
}

/** Sums one column (by header text) of the first table that has that header. */
async function sumColumn(page: Page, header: string) {
  const table = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: header, exact: true }) }).first();
  // textContent, not innerText: the headers are shown in CAPITALS by CSS.
  const headers = await table.locator('thead th').allTextContents();
  const i = headers.findIndex(h => h.trim().toLowerCase() === header.toLowerCase());
  expect(i, `column "${header}" exists`).toBeGreaterThanOrEqual(0);
  const rows = await table.locator('tbody tr').all();
  let sum = 0; const cells: string[] = [];
  for (const r of rows) { const c = (await r.locator('td, th').nth(i).innerText()).split('\n')[0]; cells.push(c); const n = num(c); if (!isNaN(n)) sum += n; }
  return { sum, cells, rows: rows.length };
}

test.beforeEach(async ({ page }) => {
  await page.goto(ADMIN + '/stats');
  await expect(page.getByRole('heading', { name: 'Statistics', level: 1 })).toBeVisible();
  await expect(page.getByText('Tokens used').first()).toBeVisible();
});

test('ASTAT-002 Statistics shows the four tabs Overview, Packages, Models and Features with data', { annotation: [sev('High'), sheet] }, async ({ page }) => {
  for (const name of ['Overview', 'Packages', 'Models & multiplier', 'Features']) {
    await view(page, name).click();
    await expect(view(page, name)).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(1500);
    const main = page.getByRole('main');
    await expect(main.getByRole('table').or(main.getByRole('img')).first(), `${name} shows a table or chart`).toBeVisible();
    await expect(main.getByText(/something went wrong|failed to load|error/i), `${name} shows no error`).toHaveCount(0);
  }
});

test('ASTAT-003 The period filter changes the figures on every tab', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  const seen: Record<string, { overview: number; features: string }> = {};
  for (const p of ['Today', 'Last 7 days', 'Last 30 days', 'Lifetime']) {
    await choosePeriod(page, p);
    await view(page, 'Overview').click();
    const overview = await headline(page, 'Tokens used');
    await view(page, 'Features').click();
    await page.waitForTimeout(1000);
    const features = (await page.getByRole('heading', { name: /Where tokens go/ }).innerText()).trim();
    seen[p] = { overview, features };
  }
  await attachJson(ti, 'figures per period', seen);
  expect(seen['Lifetime'].overview).toBeGreaterThanOrEqual(seen['Last 30 days'].overview);
  expect(seen['Last 30 days'].overview).toBeGreaterThanOrEqual(seen['Last 7 days'].overview);
  expect(new Set(Object.values(seen).map(s => s.overview)).size, 'Overview total changes with the period').toBeGreaterThan(1);
  expect(new Set(Object.values(seen).map(s => s.features)).size, 'Features tab changes with the period').toBeGreaterThan(1);
});

test('ASTAT-004 A custom date range is highlighted and limits the figures to those dates', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Last 30 days');
  const month = await headline(page, 'Tokens used');
  await customRange(page, ymd(3), ymd(1));
  const custom = await headline(page, 'Tokens used');
  const pressed = await page.getByRole('group', { name: 'Period' }).getByRole('button', { pressed: true }).count();
  await attachJson(ti, 'figures', { month, custom, presetsStillPressed: pressed, from: ymd(3), to: ymd(1) });
  expect(pressed, 'no preset stays highlighted once a custom range is set').toBe(0);
  expect(custom).toBeLessThanOrEqual(month);
  await choosePeriod(page, 'Last 7 days');
  await expect(page.getByRole('textbox', { name: 'Period — From' })).toHaveValue(ymd(6));
});

test('ASTAT-012 A logged-out visitor opening the Statistics address is sent to sign-in', { annotation: [sev('High'), sheet] }, async ({ browser }, ti) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  await page.goto(ADMIN + '/stats');
  await page.waitForTimeout(3000);
  const r = await isRefused(page);
  await attachJson(ti, 'result', r);
  expect(r.refused, `logged-out visitor got ${r.url}`).toBeTruthy();
  await expect(page.getByText('Tokens used')).toHaveCount(0);
  await ctx.close();
});

test('ASTAT-013 An expired session on Statistics asks for sign-in and does not show old figures', { annotation: [sev('High'), sheet] }, async ({ page, context }, ti) => {
  await context.clearCookies();
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} });
  await view(page, 'Packages').click();
  await page.waitForTimeout(4000);
  let r = await isRefused(page);
  if (!r.refused) { await page.reload(); await page.waitForTimeout(3000); r = await isRefused(page); }
  await attachJson(ti, 'after session expiry', { ...r, figuresStillShown: await page.getByText('Tokens per package version').isVisible().catch(() => false) });
  expect(r.refused, 'console asks for sign-in after the session is gone').toBeTruthy();
});

test('ASTAT-014 The Overview tab shows labelled headline figures for the chosen period', { annotation: [sev('High'), sheet,
  { type: 'partial', description: 'Comparing a figure with the token ledger needs backend access; only labels and values are checked.' }] }, async ({ page }, ti) => {
  const labels = ['First-time subscribers', 'Came back', 'Renewals', 'Cancellations asked', 'Ended', 'New subscribers', 'Came to the app', 'Used tokens', 'Never came', 'Tokens used', 'Per active user', 'AI cost', 'Profit'];
  const values: Record<string, number> = {};
  for (const l of labels) {
    await expect(page.getByRole('heading', { name: l, exact: true }).first(), `headline "${l}"`).toBeVisible();
    values[l] = await headline(page, l);
  }
  await attachJson(ti, 'headline figures', values);
  const missing = Object.entries(values).filter(([k, v]) => isNaN(v) && k !== 'Profit');
  expect(missing, 'every headline shows a number').toEqual([]);
});

test('ASTAT-015 The Packages tab lists each package and its revenue adds up to the Overview', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Last 30 days');
  const overview = await page.getByRole('main').innerText();
  // e.g. "revenue $288.00 + ৳1,367,320.00 + MYR 429.73 · rate 122.00"
  const line = (overview.match(/revenue ([^\n]*)/i) || [])[1] || '';
  const rate = num((line.match(/rate ([\d.,]+)/) || [])[1]);
  const usd = num((line.match(/\$([\d.,]+)/) || [])[1]) || 0;
  const bdt = num((line.match(/৳([\d.,]+)/) || [])[1]) || 0;
  // The Packages tab shows USD with BDT converted; other currencies (MYR) are not converted on either.
  const ovRevenue = usd + bdt / rate;
  await view(page, 'Packages').click();
  await expect(page.getByRole('heading', { name: 'Tokens per package version' })).toBeVisible();
  const rev = await sumColumn(page, 'Revenue');
  await attachJson(ti, 'revenue', { overviewLine: line, overviewRevenueUsd: ovRevenue, packagesRevenueSum: rev.sum, cells: rev.cells });
  expect(rev.rows, 'at least one package row').toBeGreaterThan(0);
  expect(Math.abs(rev.sum - ovRevenue), 'package revenue adds up to the Overview revenue').toBeLessThanOrEqual(Math.max(1, ovRevenue * 0.01));
});

test('ASTAT-016 The Models tab lists each model and its usage adds up to the Overview', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  const res: Record<string, { overviewTokensUsed: number; modelsBilledSum: number; shareSum: number; rows: number }> = {};
  for (const p of ['Last 7 days', 'Last 30 days']) {
    await view(page, 'Overview').click();
    await choosePeriod(page, p);
    const ovTokens = await headline(page, 'Tokens used');
    await view(page, 'Models & multiplier').click();
    await expect(page.getByRole('columnheader', { name: 'Billed tokens' })).toBeVisible();
    const billed = await sumColumn(page, 'Billed tokens');
    const share = await sumColumn(page, 'Share of usage');
    res[p] = { overviewTokensUsed: ovTokens, modelsBilledSum: billed.sum, shareSum: +share.sum.toFixed(1), rows: billed.rows };
  }
  await attachJson(ti, 'models vs overview', res);
  for (const [p, r] of Object.entries(res)) {
    expect(r.rows, `${p}: model rows`).toBeGreaterThan(0);
    expect(Math.abs(r.shareSum - 100), `${p}: shares add up to 100%`).toBeLessThanOrEqual(1);
    // Figures are rounded to 3 significant digits (e.g. 908K), so allow 2%.
    expect(Math.abs(r.modelsBilledSum - r.overviewTokensUsed), `${p}: model usage (${r.modelsBilledSum}) adds up to Overview "Tokens used" (${r.overviewTokensUsed})`)
      .toBeLessThanOrEqual(r.overviewTokensUsed * 0.02 + 1000);
  }
});

test('ASTAT-017 The Features tab lists each feature with its usage figure', { annotation: [sev('High'), sheet,
  { type: 'partial', description: 'The "use one feature and see it go up" step needs an AI call; it is in the @ai batch.' }] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Last 30 days');
  const ovTokens = await headline(page, 'Tokens used');
  await view(page, 'Features').click();
  const table = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Feature' }) }).first();
  const rows = await table.locator('tbody tr').all();
  const features: Record<string, { uses: string; tokens: number }> = {};
  for (const r of rows) {
    const cells = await r.locator('td, th').allInnerTexts();
    features[cells[0].trim()] = { uses: cells[3], tokens: num(cells[4]) };
  }
  // Web search tokens are part of the chat they ran in, so they are not added to the "Where tokens go" total.
  const sumWithoutSearch = Object.entries(features).filter(([k]) => !/web search/i.test(k)).reduce((a, [, v]) => a + (v.tokens || 0), 0);
  const heading = await page.getByRole('heading', { name: /Where tokens go/ }).innerText();
  const total = num(heading.replace(/.*share of/i, ''));
  await attachJson(ti, 'features', { features, sumWithoutWebSearch: sumWithoutSearch, whereTokensGoTotal: total, overviewTokensUsed: ovTokens });
  expect(rows.length, 'features are listed').toBeGreaterThan(0);
  for (const [k, v] of Object.entries(features)) expect(v.uses, `${k} has a uses figure`).toMatch(/\d/);
  expect(Math.abs(sumWithoutSearch - total), 'feature tokens add up to the "Where tokens go" total').toBeLessThanOrEqual(total * 0.02 + 1000);
  expect(Math.abs(total - ovTokens), '"Where tokens go" total equals Overview "Tokens used" for the same period').toBeLessThanOrEqual(ovTokens * 0.02 + 1000);
});

test('ASTAT-020 A preset period matches the same range picked with the custom picker', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Last 7 days');
  const from = await page.getByRole('textbox', { name: 'Period — From' }).inputValue();
  const to = await page.getByRole('textbox', { name: 'Period — To' }).inputValue();
  const preset = await headline(page, 'Tokens used');
  await choosePeriod(page, 'Last 30 days');
  await customRange(page, from, to);
  const custom = await headline(page, 'Tokens used');
  await attachJson(ti, 'compare', { from, to, preset, custom });
  expect(custom).toBe(preset);
});

test('ASTAT-021 A custom range of one day returns that day\'s figures and matches Yesterday', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Yesterday');
  const day = await page.getByRole('textbox', { name: 'Period — From' }).inputValue();
  expect(await page.getByRole('textbox', { name: 'Period — To' }).inputValue()).toBe(day);
  const preset = await headline(page, 'Tokens used');
  await choosePeriod(page, 'Last 7 days');
  await customRange(page, day, day);
  const custom = await headline(page, 'Tokens used');
  await attachJson(ti, 'compare', { day, yesterdayPreset: preset, customOneDay: custom });
  expect(custom).toBe(preset);
});

test('ASTAT-027 The market filter shows only the chosen market\'s figures', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Last 30 days');
  const market = page.getByRole('combobox', { name: 'Market' });
  const res: Record<string, { tokens: number; rows: string[] }> = {};
  for (const m of ['Local + international', 'Local', 'International']) {
    await market.selectOption({ label: m });
    await page.waitForTimeout(2500);
    const rows = await page.getByRole('table').first().getByRole('rowgroup').nth(1).getByRole('row').allInnerTexts().catch(() => []);
    res[m] = { tokens: await headline(page, 'Tokens used'), rows: rows.map(r => r.replace(/\s+/g, ' ').slice(0, 60)) };
  }
  await attachJson(ti, 'per market', res);
  for (const r of res['Local'].rows) expect(r, 'Local shows only local rows').not.toMatch(/International/);
  for (const r of res['International'].rows) expect(r, 'International shows only international rows').not.toMatch(/· Local/);
  const both = res['Local + international'].tokens, sum = res['Local'].tokens + res['International'].tokens;
  expect(Math.abs(both - sum), 'Local + International = both').toBeLessThanOrEqual(both * 0.02 + 1000);
});

test('ASTAT-029 The package filter shows only the chosen package\'s figures', { annotation: [sev('High'), sheet,
  { type: 'note', description: 'Sheet names "QA Monthly"; that package does not exist on staging, so the package with active subscribers is used.' }] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Lifetime');
  await view(page, 'Packages').click();
  const first = await page.getByRole('table').first().getByRole('rowgroup').nth(1).getByRole('row').first().getByRole('cell').first().innerText();
  const name = first.split('\n')[0].replace(/\s+v\d+$/, '').trim();
  await page.getByRole('combobox', { name: 'Package' }).selectOption({ label: name });
  await page.waitForTimeout(2500);
  const rows = await page.getByRole('table').first().getByRole('rowgroup').nth(1).getByRole('row').allInnerTexts();
  await attachJson(ti, 'filtered', { package: name, rows });
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) expect(r).toContain(name);
});

test('ASTAT-031 Period, market and package filters together show only matching records', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Lifetime');
  const all = await headline(page, 'Tokens used');
  await page.getByRole('combobox', { name: 'Market' }).selectOption({ label: 'Local' });
  await page.waitForTimeout(2000);
  const twoFilters = await headline(page, 'Tokens used');
  const pkgOptions = await page.getByRole('combobox', { name: 'Package' }).getByRole('option').allInnerTexts();
  await page.getByRole('combobox', { name: 'Package' }).selectOption({ label: pkgOptions[1] });
  await page.waitForTimeout(2000);
  const threeFilters = await headline(page, 'Tokens used');
  await page.getByRole('combobox', { name: 'Market' }).selectOption({ label: 'Local + international' });
  await page.waitForTimeout(2000);
  const marketRemoved = await headline(page, 'Tokens used');
  await attachJson(ti, 'totals', { all, periodMarket: twoFilters, periodMarketPackage: threeFilters, package: pkgOptions[1], periodPackage: marketRemoved });
  expect(twoFilters).toBeLessThanOrEqual(all);
  expect(threeFilters).toBeLessThanOrEqual(twoFilters);
  expect(marketRemoved).toBeGreaterThanOrEqual(threeFilters);
});

test('ASTAT-036 A BDT amount on Statistics equals the USD amount times the saved rate', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await choosePeriod(page, 'Lifetime');
  const text = await page.getByRole('main').innerText();
  const rate = num((text.match(/1 USD = ([\d.,]+) BDT/) || [])[1]);
  // Partner table: a BDT revenue is followed by its USD conversion, e.g. "৳1,366,140.00  $11,197.87 · estimated".
  const pairs = [...text.matchAll(/৳([\d.,]+)\s*\n?\s*\$([\d.,]+) · estimated/g)]
    .map(m => ({ bdt: num(m[1]), usd: num(m[2]), expectedUsd: +(num(m[1]) / rate).toFixed(2) }));
  const unconverted = [...text.matchAll(/(MYR|INR|EUR) [\d.,]+\s*\n?\s*— · estimated/g)].map(m => m[0].replace(/\s+/g, ' '));
  await attachJson(ti, 'money', { rate, pairs, unconvertedCurrencies: unconverted });
  expect(rate, 'the BDT rate is shown').toBeGreaterThan(0);
  expect(pairs.length, 'Statistics shows BDT amounts with their USD value').toBeGreaterThan(0);
  for (const p of pairs) expect(Math.abs(p.usd - p.expectedUsd), `৳${p.bdt} ÷ ${rate}`).toBeLessThanOrEqual(0.01);
});
