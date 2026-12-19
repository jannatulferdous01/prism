/**
 * Prompt Lab (web app) — UI-only cases from sheet "Prompt Lab". No AI message is sent:
 * "Use in chat" only fills the composer. Favourites are cleared again after each test.
 * Console-side cases (PLB-019..028) are in the admin-change batch.
 */
import { test, expect } from '../fixtures';
import { Page } from '@playwright/test';
import { autoAcceptCookies, setAccountLanguage, attachJson, attachShot, hasHorizontalScroll, BASE } from '../helpers/prism';

const sev = (s: string) => ({ type: 'severity', description: s });
const sheet = { type: 'sheet', description: 'Prompt Lab' };

const cards = (page: Page) => page.getByRole('main').getByRole('article');
const search = (page: Page) => page.getByRole('main').getByRole('searchbox').first();
const favTab = (page: Page) => page.getByRole('tablist', { name: 'Prompt categories' }).getByRole('tab', { name: /Favourites/ });
const favCount = async (page: Page) => Number(((await favTab(page).innerText()).match(/\((\d+)\)/) || [])[1]);

async function open(page: Page) {
  await page.goto('/prompt-lab');
  await expect(cards(page).first()).toBeVisible();
}

/** Removes every favourite (cleanup). */
async function clearFavourites(page: Page) {
  await open(page);
  const remove = page.getByRole('button', { name: /Remove from favourites/ });
  for (let i = 0; i < 10 && await remove.count(); i++) { await remove.first().click(); await page.waitForTimeout(700); }
}

test.beforeEach(async ({ page }) => { await autoAcceptCookies(page); });

test('PLB-001 A paid user opens Prompt Lab from the sidebar and sees categories and prompt cards', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await page.goto('/chat');
  await page.getByRole('complementary').getByRole('button', { name: 'Prompt Lab' }).click();
  await expect(page).toHaveURL(/\/prompt-lab/);
  await expect(page.getByRole('tablist', { name: 'Prompt categories' })).toBeVisible();
  await expect(search(page)).toBeVisible();
  await expect(favTab(page)).toHaveText(/★ Favourites \(\d+\)/);
  const first = cards(page).first();
  await expect(first.getByRole('heading')).toBeVisible();
  await expect(first.getByRole('paragraph').first()).toBeVisible();
  await expect(first).toContainText(/\d+ uses?/);
  for (const b of ['Preview', 'Copy', 'Use in chat']) await expect(first.getByRole('button', { name: b })).toBeVisible();
  await attachJson(ti, 'cards', await cards(page).getByRole('heading').allInnerTexts());
});

test('PLB-003 Search finds prompts by title, summary and prompt text', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  await open(page);
  const card = cards(page).first();
  const title = await card.getByRole('heading').innerText();
  const summary = await card.getByRole('paragraph').first().innerText();
  await card.getByRole('button', { name: 'Preview' }).click();
  const body = await page.getByRole('dialog').getByRole('paragraph').first().innerText();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  // Pick words that appear only in that field.
  const words = (s: string) => s.toLowerCase().match(/[a-z]{6,}/g) || [];
  const tl = title.toLowerCase(), sl = summary.toLowerCase();
  const fromTitle = words(title)[0];
  const fromSummary = words(summary).find(w => !tl.includes(w));
  const fromBody = words(body).find(w => !tl.includes(w) && !sl.includes(w));
  const res: Record<string, { word?: string; titles: string[] }> = {};
  for (const [k, w] of [['title', fromTitle], ['summary', fromSummary], ['body', fromBody]] as const) {
    if (!w) continue;
    await search(page).fill(w); await page.waitForTimeout(1200);
    res[k] = { word: w, titles: await cards(page).getByRole('heading').allInnerTexts() };
  }
  await search(page).fill('');
  await attachJson(ti, 'searches', { prompt: title, res });
  for (const [k, r] of Object.entries(res)) expect(r.titles, `search by ${k} word "${r.word}" finds the prompt`).toContain(title);
  expect(res.body?.titles, 'search by a word only in the prompt body finds the prompt').toContain(title);
});

test('PLB-004 Search works in Bangla', { annotation: [sev('Medium'), sheet] }, async ({ page }, ti) => {
  try {
    await setAccountLanguage(page, 'bn');
    await open(page);
    const titlesBn = await cards(page).getByRole('heading').allInnerTexts();
    await search(page).fill('ইমেইল'); await page.waitForTimeout(1500);
    const found = await cards(page).getByRole('heading').allInnerTexts();
    // Also search a Bangla word taken from a card that is shown in Bangla, if any.
    const bnWord = titlesBn.join(' ').match(/[ঀ-৿]{3,}/)?.[0];
    let foundByCardWord: string[] = [];
    if (bnWord) { await search(page).fill(bnWord); await page.waitForTimeout(1500); foundByCardWord = await cards(page).getByRole('heading').allInnerTexts(); }
    await attachJson(ti, 'bangla search', { cardTitlesInBangla: titlesBn, 'ইমেইল': found, bnWord, foundByCardWord });
    expect(found.length + foundByCardWord.length, 'a Bangla word finds the prompt whose Bangla version holds it').toBeGreaterThan(0);
  } finally { await setAccountLanguage(page, 'en'); }
});

test('PLB-005 A search with no match shows an empty state and clearing brings all prompts back', { annotation: [sev('Low'), sheet] }, async ({ page }) => {
  await open(page);
  const all = await cards(page).count();
  await search(page).fill('zzqqxx-no-such-prompt'); await page.waitForTimeout(1200);
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByText(/No prompts match/i)).toBeVisible();
  await search(page).fill(''); await page.waitForTimeout(1200);
  await expect(cards(page)).toHaveCount(all);
});

test('PLB-006 Category chips filter the list and work together with search', { annotation: [sev('Medium'), sheet,
  { type: 'note', description: 'Staging has no "Marketing" category; the first real category chip is used.' }] }, async ({ page }, ti) => {
  await open(page);
  const all = await cards(page).count();
  const chips = page.getByRole('tablist', { name: 'Prompt categories' }).getByRole('tab');
  const chip = chips.filter({ hasNotText: /^All$|Favourites/ }).first();
  const name = (await chip.innerText()).trim();
  await chip.click(); await page.waitForTimeout(1000);
  await expect(chip).toHaveAttribute('aria-selected', 'true');
  const inChip = await cards(page).allInnerTexts();
  for (const c of inChip) expect(c.toLowerCase(), `card belongs to ${name}`).toContain(name.toLowerCase());
  const word = (await cards(page).first().getByRole('heading').innerText()).split(/\s+/).find(w => w.length > 4) || '';
  await search(page).fill(word); await page.waitForTimeout(1200);
  const both = await cards(page).allInnerTexts();
  await attachJson(ti, 'filter', { chip: name, all, inChip: inChip.length, word, both: both.length });
  for (const c of both) { expect(c.toLowerCase()).toContain(name.toLowerCase()); expect(c.toLowerCase()).toContain(word.toLowerCase()); }
  await search(page).fill('');
  await chips.filter({ hasText: /^All$/ }).click(); await page.waitForTimeout(1000);
  await expect(cards(page)).toHaveCount(all);
});

test.describe('Favourites', () => {
  test.afterEach(async ({ page }) => { await clearFavourites(page); });

  test('PLB-007 A favourite is added and removed and the Favourites count updates', { annotation: [sev('Medium'), sheet] }, async ({ page }, ti) => {
    await clearFavourites(page);
    expect(await favCount(page)).toBe(0);
    const titles: string[] = [];
    for (const i of [0, 1]) {
      const c = cards(page).nth(i);
      titles.push(await c.getByRole('heading').innerText());
      await c.getByRole('button', { name: 'Add to favourites' }).click(); await page.waitForTimeout(600);
    }
    await expect(favTab(page)).toHaveText(/\(2\)/);
    await favTab(page).click(); await page.waitForTimeout(1000);
    const listed = await cards(page).getByRole('heading').allInnerTexts();
    expect(listed.sort()).toEqual([...titles].sort());
    await cards(page).first().getByRole('button', { name: /Remove from favourites/ }).click(); await page.waitForTimeout(800);
    await expect(favTab(page)).toHaveText(/\(1\)/);
    await attachJson(ti, 'favourites', { starred: titles, listed });
  });

  test('PLB-008 Favourites are kept after reload and on another device', { annotation: [sev('Medium'), sheet] }, async ({ page, browser }, ti) => {
    await clearFavourites(page);
    const titles: string[] = [];
    for (const i of [0, 1]) {
      const c = cards(page).nth(i);
      titles.push(await c.getByRole('heading').innerText());
      await c.getByRole('button', { name: 'Add to favourites' }).click(); await page.waitForTimeout(600);
    }
    await page.reload();
    await expect(favTab(page)).toHaveText(/\(2\)/);
    // A second browser on the same account.
    const ctx2 = await browser.newContext({ storageState: 'playwright/.auth/user.json' });
    const p2 = await ctx2.newPage();
    await autoAcceptCookies(p2);
    await p2.goto(BASE + '/prompt-lab');
    await expect(favTab(p2)).toHaveText(/\(2\)/);
    await favTab(p2).click(); await p2.waitForTimeout(1000);
    const listed = await cards(p2).getByRole('heading').allInnerTexts();
    await attachJson(ti, 'second device', { starred: titles, listed });
    expect(listed.sort()).toEqual([...titles].sort());
    await ctx2.close();
  });
});

test('PLB-009 Preview shows the full prompt and closing collapses it', { annotation: [sev('Medium'), sheet] }, async ({ page }, ti) => {
  await open(page);
  const card = cards(page).first();
  const title = await card.getByRole('heading').innerText();
  await card.getByRole('button', { name: 'Preview' }).click();
  const d = page.getByRole('dialog');
  await expect(d).toBeVisible();
  await expect(d.getByRole('heading')).toHaveText(title);
  const body = await d.getByRole('paragraph').first().innerText();
  await attachShot(page, ti, 'preview');
  expect(body.length, 'the full prompt text is shown').toBeGreaterThan(50);
  expect(body.endsWith('…'), 'not cut off').toBeFalsy();
  await d.getByRole('button', { name: /Close|Hide/ }).click();
  await expect(d).toBeHidden();
});

test('PLB-010 Copy copies the exact prompt text', { annotation: [sev('Medium'), sheet] }, async ({ page, context }, ti) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await open(page);
  const card = cards(page).first();
  await card.getByRole('button', { name: 'Preview' }).click();
  const body = (await page.getByRole('dialog').getByRole('paragraph').first().innerText()).trim();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await card.getByRole('button', { name: 'Copy' }).click();
  await page.waitForTimeout(800);
  const clip = (await page.evaluate(() => navigator.clipboard.readText())).trim();
  // The preview shows line breaks as rendered text; compare the words, not the whitespace.
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  await attachJson(ti, 'copy', { previewLength: body.length, clipboardLength: clip.length, sameIgnoringWhitespace: norm(clip) === norm(body), clipboardStart: clip.slice(0, 160) });
  expect(norm(clip)).toBe(norm(body));
});

test('PLB-011 Use in chat fills the composer on /chat and does not send', { annotation: [sev('Critical'), sheet] }, async ({ page }, ti) => {
  await open(page);
  const card = cards(page).first();
  await card.getByRole('button', { name: 'Preview' }).click();
  const body = (await page.getByRole('dialog').getByRole('paragraph').first().innerText()).trim();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  const sends: string[] = [];
  page.on('request', r => { if (r.method() === 'POST' && /\/(messages|turns|chats)\b/.test(r.url())) sends.push(r.url()); });
  await card.getByRole('button', { name: 'Use in chat' }).click();
  await expect(page).toHaveURL(/\/chat/);
  const composer = page.getByRole('textbox', { name: 'Message' });
  await expect(composer).toContainText(body.slice(0, 40));
  await page.waitForTimeout(10_000);
  const value = await composer.innerText();
  await attachJson(ti, 'composer', { composerStart: value.slice(0, 120), sendRequests: sends });
  expect(sends, 'nothing is sent').toEqual([]);
  await expect(composer).toContainText(body.slice(0, 40));
  await composer.fill('');
});

test('PLB-012 Use in chat counts one use', { annotation: [sev('Medium'), sheet] }, async ({ page }, ti) => {
  await open(page);
  const uses = async () => Number(((await cards(page).first().innerText()).match(/(\d+) uses?/) || [])[1]);
  const title = await cards(page).first().getByRole('heading').innerText();
  const before = await uses();
  await cards(page).first().getByRole('button', { name: 'Use in chat' }).click();
  await expect(page).toHaveURL(/\/chat/);
  await page.getByRole('textbox', { name: 'Message' }).fill('');
  await open(page);
  await page.reload(); await expect(cards(page).first()).toBeVisible();
  const card = cards(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const after = Number(((await card.innerText()).match(/(\d+) uses?/) || [])[1]);
  await attachJson(ti, 'use count', { title, before, after });
  expect(after).toBe(before + 1);
});

test('PLB-013 Use in chat while the composer already has a draft does not lose the draft silently', { annotation: [sev('Medium'), sheet,
  { type: 'note', description: 'The sheet asks to record what happens (replace or ask first).' }] }, async ({ page }, ti) => {
  await page.goto('/chat');
  const composer = page.getByRole('textbox', { name: 'Message' });
  await composer.fill('my draft');
  await page.waitForTimeout(1000);
  await open(page);
  const prompt = (await cards(page).first().getByRole('paragraph').first().innerText()).slice(0, 20);
  await cards(page).first().getByRole('button', { name: 'Use in chat' }).click();
  await page.waitForTimeout(1500);
  const dialog = await page.getByRole('dialog').or(page.getByRole('alertdialog')).first().innerText().catch(() => '');
  await page.waitForURL(/\/chat/).catch(() => {});
  await page.waitForTimeout(3000);
  const value = await composer.innerText().catch(() => '');
  const behaviour = dialog ? 'asked first'
    : value.includes('my draft') ? 'kept the draft'
    : value.trim() === '' ? 'composer left empty: both the draft and the prompt are gone'
    : 'replaced the draft without asking';
  ti.annotations.push({ type: 'prompt summary start', description: prompt });
  await attachShot(page, ti, 'after Use in chat');
  await attachJson(ti, 'what happened', { behaviour, dialog, composerStart: value.slice(0, 120) });
  ti.annotations.push({ type: 'observed', description: behaviour });
  await composer.fill('').catch(() => {});
  expect(behaviour, 'the draft is not lost without warning').toMatch(/asked first|kept the draft/);
});

test('PLB-015 Prompts show in the user\'s language with English as the fallback', { annotation: [sev('High'), sheet] }, async ({ page }, ti) => {
  const res: Record<string, string[]> = {};
  try {
    for (const lang of ['en', 'bn', 'ar', 'fr'] as const) {
      await setAccountLanguage(page, lang);
      await open(page);
      res[lang] = await cards(page).getByRole('heading').allInnerTexts();
    }
  } finally { await setAccountLanguage(page, 'en'); }
  await attachJson(ti, 'titles per language', res);
  const n = res.en.length;
  for (const l of ['bn', 'ar', 'fr']) expect(res[l].length, `${l}: every prompt is still shown (English fallback)`).toBe(n);
  const translatedBn = res.bn.filter(t => /[ঀ-৿]/.test(t));
  expect(translatedBn.length, 'a prompt with a Bangla version shows in Bangla').toBeGreaterThan(0);
  for (const t of res.en) expect(t, 'English titles carry no "Title (EN):" label').not.toMatch(/^Title \(EN\):/);
});

test('PLB-016 Prompt Lab layout in Arabic and at phone width', { annotation: [sev('Medium'), sheet] }, async ({ page }, ti) => {
  try {
    await setAccountLanguage(page, 'ar');
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const scroll = await hasHorizontalScroll(page);
    const chips = await page.getByRole('tablist', { name: /./ }).first().evaluate(e => ({ overflowX: getComputedStyle(e).overflowX, flexWrap: getComputedStyle(e).flexWrap, fits: e.scrollWidth <= e.clientWidth + 1 }));
    const cardFits = await cards(page).first().evaluate(e => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= window.innerWidth + 1; });
    await attachShot(page, ti, 'Arabic 375px');
    await attachJson(ti, 'layout', { horizontalScroll: scroll, chips, cardFits });
    expect(scroll, 'no sideways page scroll').toBeFalsy();
    expect(cardFits, 'cards fit the screen').toBeTruthy();
    expect(chips.fits || /auto|scroll/.test(chips.overflowX) || chips.flexWrap === 'wrap', 'chips scroll or wrap').toBeTruthy();
  } finally { await setAccountLanguage(page, 'en'); }
});
