/**
 * Admin console > Prism's own costs and Token usage — read-only cases (sheet "Admin - Costs and Token Usage").
 * Cases that need an AI call (ACOST-024, ACOST-044) are tagged @ai and live in the AI batch.
 */
import { test, expect } from '../fixtures';
import { Page, request } from '@playwright/test';
import { ADMIN, num, choosePeriod, customRange, ymd, dayTotalRows, sumDayTotals } from '../helpers/admin';
import { attachJson, BASE } from '../helpers/prism';
import { AUTH_FILE } from '../../playwright.config';

const sev = (s: string) => ({ type: 'severity', description: s });
const sheet = { type: 'sheet', description: 'Admin - Costs and Token Usage' };

/** Headline of the Costs page: total tokens and requests for the period. */
async function costsHeadline(page: Page) {
  const t = await page.getByRole('main').innerText();
  const m = t.match(/([\d,]+) tokens\s+([\d,]+) requests to the AI companies/);
  const cov = t.match(/Covered by users.? tokens · ([\d.]+)%\s+([\d,]+) tokens/);
  const prism = t.match(/Paid by Prism · ([\d.]+)%\s+([\d,]+) tokens/);
  return {
    tokens: num(m?.[1]), requests: num(m?.[2]),
    coveredPct: num(cov?.[1]), coveredTokens: num(cov?.[2]),
    prismPct: num(prism?.[1]), prismTokens: num(prism?.[2]),
  };
}

/** Day labels of the day-by-day grid on the current page, e.g. ["3 Dec (today)", "2 Dec"]. */
async function dayLabels(page: Page) {
  return (await dayTotalRows(page).allInnerTexts()).map(t => t.split(/Day total/)[0].replace(/\s+/g, ' ').trim());
}

const next = (page: Page) => page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: /Next/ });
const prev = (page: Page) => page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: /Previous/ });

async function openCosts(page: Page) {
  await page.goto(ADMIN + '/costs');
  await expect(page.getByRole('heading', { name: "Prism's own costs" })).toBeVisible();
  await expect(page.getByText('requests to the AI companies')).toBeVisible();
}
async function openTokenUsage(page: Page) {
  await page.goto(ADMIN + '/costs/token-usage');
  await expect(page.getByRole('heading', { name: 'Tokens used, day by day' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Tokens used, day by day' })).toBeVisible();
}

test('ACOST-001 The Costs page shows its charts, the who-paid bar and the kind-of-work bars with data', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openCosts(page);
  const main = page.getByRole('main');
  await expect(main.getByRole('img', { name: /Share of tokens/ })).toBeVisible();
  await expect(main.getByRole('img', { name: /Token mix/ })).toBeVisible();
  const bars = main.getByRole('group', { name: 'Tokens used per day' }).last().getByRole('button');
  expect(await bars.count(), 'day bars are drawn').toBeGreaterThan(0);
  const label = await bars.first().getAttribute('aria-label') || await bars.first().innerText();
  expect(label, 'a bar tells its value').toMatch(/\d[\d,]* tokens/);
  await bars.first().hover();
  const h = await costsHeadline(page);
  await attachJson(ti, 'costs headline', { ...h, firstBar: label });
  expect(h.tokens).toBeGreaterThan(0);
  expect(h.coveredTokens + h.prismTokens, 'who-paid parts add up to the total').toBe(h.tokens);
  await expect(main.getByText(/something went wrong|failed to load/i)).toHaveCount(0);
});

test('ACOST-002 The Token usage page shows its charts and the day-by-day grid', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openTokenUsage(page);
  const main = page.getByRole('main');
  await expect(main.getByRole('group', { name: 'Tokens per day by provider' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Busiest days' })).toBeVisible();
  const days = await dayLabels(page);
  await attachJson(ti, 'days on page 1', days);
  expect(days.length).toBeGreaterThan(0);
  // Newest first: "today" is the first row.
  expect(days[0]).toMatch(/today/);
});

test('ACOST-003 The day-by-day grid shows 10 days a page and Previous / Next move between pages', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openTokenUsage(page);
  await choosePeriod(page, 'Last 30 days');
  const pages: string[][] = [await dayLabels(page)];
  await expect(prev(page), 'Previous is disabled on the first page').toBeDisabled();
  await next(page).click(); await page.waitForTimeout(1500); pages.push(await dayLabels(page));
  await next(page).click(); await page.waitForTimeout(1500); pages.push(await dayLabels(page));
  await prev(page).click(); await page.waitForTimeout(1500);
  const back = await dayLabels(page);
  // Forward again to page 3, then on to the last page.
  await next(page).click(); await page.waitForTimeout(1500);
  while (await next(page).isEnabled()) { await next(page).click(); await page.waitForTimeout(1500); pages.push(await dayLabels(page)); }
  const status = await page.getByRole('navigation', { name: 'Pages' }).innerText();
  await attachJson(ti, 'pages', { pages, backToPage2: back, status });
  const all = pages.flat();
  expect(pages[0].length, 'page 1 shows 10 days').toBe(10);
  expect(back, 'Previous returns to page 2').toEqual(pages[1]);
  expect(new Set(all).size, 'no day repeated across pages').toBe(all.length);
  expect(all.length, 'Last 30 days has 30 days across the pages').toBe(30);
  await expect(next(page), 'Next is disabled on the last page').toBeDisabled();
});

test('ACOST-004 Provider and kind-of-work filters narrow the Costs and Token usage figures', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  const res: Record<string, number> = {};
  // Token usage
  await openTokenUsage(page);
  await choosePeriod(page, 'Last 30 days');
  const tu = async () => { let s = 0; for (const b of await page.getByRole('group', { name: 'Tokens per day by provider' }).getByRole('button').all()) s += num(((await b.getAttribute('aria-label')) || (await b.innerText())).split(':')[1]); return s; };
  res.tuAll = await tu();
  await page.getByRole('combobox', { name: 'Provider' }).selectOption({ label: 'OpenAI' }); await page.waitForTimeout(2500);
  res.tuOpenAI = await tu();
  await page.getByRole('combobox', { name: 'Kind of model' }).selectOption({ label: 'Chat' }); await page.waitForTimeout(2500);
  res.tuOpenAIChat = await tu();
  await page.getByRole('combobox', { name: 'Provider' }).selectOption({ label: 'All providers' });
  await page.getByRole('combobox', { name: 'Kind of model' }).selectOption({ label: 'All kinds' }); await page.waitForTimeout(2500);
  res.tuCleared = await tu();
  // Costs
  await openCosts(page);
  await choosePeriod(page, 'Last 30 days');
  res.costsAll = (await costsHeadline(page)).tokens;
  await page.getByRole('combobox', { name: 'Provider' }).selectOption({ label: 'OpenAI' }); await page.waitForTimeout(2500);
  res.costsOpenAI = (await costsHeadline(page)).tokens;
  await page.getByRole('combobox', { name: 'Kind of model' }).selectOption({ label: 'Chat' }); await page.waitForTimeout(2500);
  res.costsOpenAIChat = (await costsHeadline(page)).tokens;
  await page.getByRole('combobox', { name: 'Provider' }).selectOption({ label: 'All providers' });
  await page.getByRole('combobox', { name: 'Kind of model' }).selectOption({ label: 'All kinds' }); await page.waitForTimeout(2500);
  res.costsCleared = (await costsHeadline(page)).tokens;
  await attachJson(ti, 'totals', res);
  expect(res.tuOpenAI).toBeLessThan(res.tuAll);
  expect(res.tuOpenAIChat).toBeLessThanOrEqual(res.tuOpenAI);
  expect(res.tuCleared, 'clearing brings the first total back').toBe(res.tuAll);
  expect(res.costsOpenAI).toBeLessThan(res.costsAll);
  expect(res.costsOpenAIChat).toBeLessThanOrEqual(res.costsOpenAI);
  expect(res.costsCleared).toBe(res.costsAll);
  expect(res.costsOpenAI, 'both pages agree for OpenAI').toBe(res.tuOpenAI);
});

test('ACOST-012 Costs and Token usage data requests are refused for a normal user session', { annotation: [sev('Critical'), sheet] }, async ({ page }, ti) => {
  // Record the data requests the Costs page makes.
  const calls: string[] = [];
  page.on('request', r => { if (['fetch', 'xhr'].includes(r.resourceType()) && /cost|usage|token/i.test(r.url())) calls.push(r.url()); });
  await openCosts(page);
  await page.goto(ADMIN + '/costs/token-usage'); await page.waitForTimeout(3000);
  const urls = [...new Set(calls)].filter(u => u.includes('/api/'));
  expect(urls.length, 'the console loads its data through API requests').toBeGreaterThan(0);
  // Replay them as the normal web-app user, and with no session at all.
  const asUser = await request.newContext({ storageState: AUTH_FILE, extraHTTPHeaders: { Origin: ADMIN, Referer: ADMIN + '/costs' } });
  // An explicit empty session: otherwise the test runner would reuse the admin login.
  const anon = await request.newContext({ storageState: { cookies: [], origins: [] } });
  const out: { url: string; user: number; anon: number; userBody: string }[] = [];
  for (const u of urls) {
    const a = await asUser.get(u); const b = await anon.get(u);
    out.push({ url: u, user: a.status(), anon: b.status(), userBody: (await a.text()).slice(0, 120) });
  }
  // The user token from the web app (bearer cookie) also must not work against the console API.
  await attachJson(ti, 'replayed requests', out);
  for (const o of out) {
    expect(o.user, `${o.url} as a normal user`).toBeGreaterThanOrEqual(400);
    expect(o.anon, `${o.url} with no session`).toBeGreaterThanOrEqual(400);
    expect(o.userBody).not.toMatch(/"tokens"\s*:\s*\d|requests_?count/i);
  }
  await asUser.dispose(); await anon.dispose();
});

test('ACOST-013 The Costs headline equals the sum of the day rows for the same period', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openCosts(page);
  await choosePeriod(page, 'Last 7 days');
  const h = await costsHeadline(page);
  await openTokenUsage(page);
  await choosePeriod(page, 'Last 7 days');
  const d = await sumDayTotals(page);
  await attachJson(ti, 'compare', { costsHeadline: h.tokens, dayRowsSum: d.sum, days: d.days });
  expect(d.days).toBe(7);
  expect(d.sum).toBe(h.tokens);
});

test('ACOST-014 The who-paid bar splits the cost into named groups that add up to 100 percent', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openCosts(page);
  for (const p of ['This month', 'Last 30 days']) {
    await choosePeriod(page, p);
    const h = await costsHeadline(page);
    await attachJson(ti, p, h);
    await expect(page.getByText(/Covered by users.? tokens/).first()).toBeVisible();
    await expect(page.getByText(/Paid by Prism/).first()).toBeVisible();
    expect(Math.abs(h.coveredPct + h.prismPct - 100), `${p}: parts add up to 100%`).toBeLessThanOrEqual(0.1);
    expect(h.coveredTokens + h.prismTokens, `${p}: token parts add up to the total`).toBe(h.tokens);
  }
});

test('ACOST-016 The kind-of-work figures add up to the total', { annotation: [sev('High'), sheet,
  { type: 'note', description: 'The page offers kinds Chat, Image, Voice to text and Embedding (no separate "web search" or "file" kind).' }] }, async ({ page }, ti) => {
  await openCosts(page);
  await choosePeriod(page, 'Last 30 days');
  const total = (await costsHeadline(page)).tokens;
  const kinds = (await page.getByRole('combobox', { name: 'Kind of model' }).getByRole('option').allInnerTexts()).filter(k => k !== 'All kinds');
  const per: Record<string, number> = {};
  for (const k of kinds) {
    await page.getByRole('combobox', { name: 'Kind of model' }).selectOption({ label: k }); await page.waitForTimeout(2500);
    per[k] = (await costsHeadline(page)).tokens || 0;
  }
  const sum = Object.values(per).reduce((a, b) => a + b, 0);
  await attachJson(ti, 'per kind', { total, per, sum });
  expect(sum).toBe(total);
});

test('ACOST-023 The Token usage charts show real tokens and billed tokens as separate series', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openTokenUsage(page);
  const text = await page.getByRole('main').innerText();
  const legend = await page.getByRole('group', { name: 'Tokens per day by provider' }).locator('xpath=following-sibling::*[1]').innerText().catch(() => '');
  await attachJson(ti, 'what the page shows', { legend, mentionsBilled: /billed|charged/i.test(text), mentionsReal: /real|counted/i.test(text) });
  expect(/billed|charged/i.test(text), 'the Token usage page shows billed (charged) tokens next to real tokens').toBeTruthy();
});

test('ACOST-027 With exactly 10 days the grid shows one page and Previous and Next are disabled', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openTokenUsage(page);
  await customRange(page, ymd(10), ymd(1));
  const days = await dayLabels(page);
  await attachJson(ti, 'days', days);
  expect(days.length).toBe(10);
  await expect(prev(page)).toBeDisabled();
  await expect(next(page)).toBeDisabled();
});

test('ACOST-028 With 11 days the second page shows 1 row', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openTokenUsage(page);
  await customRange(page, ymd(11), ymd(1));
  const p1 = await dayLabels(page);
  await next(page).click(); await page.waitForTimeout(1500);
  const p2 = await dayLabels(page);
  await attachJson(ti, 'pages', { p1, p2 });
  expect(p1.length).toBe(10);
  expect(p2.length).toBe(1);
  await expect(next(page)).toBeDisabled();
});

test('ACOST-032 The provider filter lists every provider and each choice shows only that provider', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openCosts(page);
  await choosePeriod(page, 'Last 30 days');
  const total = (await costsHeadline(page)).tokens;
  const tableProviders = (await page.getByRole('table', { name: 'Tokens used by provider' }).locator('tbody tr').allInnerTexts())
    .map(t => t.replace(/^Show .*?’s models\s*/, '').split(/\s/)[0]).filter(Boolean);
  const options = (await page.getByRole('combobox', { name: 'Provider' }).getByRole('option').allInnerTexts()).filter(o => o !== 'All providers');
  const per: Record<string, number> = {};
  for (const o of options) {
    await page.getByRole('combobox', { name: 'Provider' }).selectOption({ label: o }); await page.waitForTimeout(2500);
    per[o] = (await costsHeadline(page)).tokens || 0;
    const rows = await page.getByRole('table', { name: 'Tokens used by provider' }).locator('tbody tr').allInnerTexts().catch(() => []);
    for (const r of rows.filter(r => /\d/.test(r))) expect(r, `${o} filter shows only ${o}`).toContain(o);
  }
  const sum = Object.values(per).reduce((a, b) => a + b, 0);
  await attachJson(ti, 'providers', { options, tableProviders, per, sum, total });
  for (const p of tableProviders) expect(options, `${p} is in the filter`).toContain(p);
  expect(sum).toBe(total);
});

test('ACOST-033 The kind-of-work filter gives the same figure on Costs and Token usage', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openCosts(page);
  await choosePeriod(page, 'Last 7 days');
  await page.getByRole('combobox', { name: 'Kind of model' }).selectOption({ label: 'Chat' }); await page.waitForTimeout(2500);
  const costs = (await costsHeadline(page)).tokens;
  await openTokenUsage(page);
  await choosePeriod(page, 'Last 7 days');
  await page.getByRole('combobox', { name: 'Kind of model' }).selectOption({ label: 'Chat' }); await page.waitForTimeout(2500);
  const tu = await sumDayTotals(page);
  await attachJson(ti, 'chat tokens', { costs, tokenUsage: tu.sum });
  expect(tu.sum).toBe(costs);
});

test('ACOST-034 The Yesterday filter matches yesterday\'s day row', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openCosts(page);
  await choosePeriod(page, 'Yesterday');
  const y = (await costsHeadline(page)).tokens;
  await openTokenUsage(page);
  await choosePeriod(page, 'Last 7 days');
  const rows = await dayTotalRows(page).all();
  const row = rows[1]; // [0] is today, newest first
  const label = (await row.innerText()).split('Day total')[0].trim();
  const rowTotal = num(await row.locator('td, th').nth(7).innerText());
  await attachJson(ti, 'yesterday', { costsYesterday: y, gridRow: label, gridTotal: rowTotal });
  expect(rowTotal).toBe(y);
});

test('ACOST-035 Lifetime is not lower than any shorter period', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await openCosts(page);
  const t: Record<string, number> = {};
  for (const p of ['Today', 'Last 7 days', 'Last 30 days', 'Lifetime']) { await choosePeriod(page, p); t[p] = (await costsHeadline(page)).tokens; }
  await attachJson(ti, 'totals', t);
  expect(t['Lifetime']).toBeGreaterThanOrEqual(t['Last 30 days']);
  expect(t['Last 30 days']).toBeGreaterThanOrEqual(t['Last 7 days']);
  expect(t['Last 7 days']).toBeGreaterThanOrEqual(t['Today']);
});
