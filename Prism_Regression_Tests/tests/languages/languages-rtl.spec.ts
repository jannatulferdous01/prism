/**
 * Prism — Languages and RTL (sheet "Languages and RTL", LNG-001 … LNG-024)
 * Source: Prism_R1_Test_Cases_R3(1).xlsx
 *
 * Each test title starts with the sheet's Test Case ID so results map 1:1 to the spreadsheet.
 * Cases that need something this suite does not have (admin account, email inbox) are marked
 * test.fixme with the reason, and stay manual.
 */
import { test, expect } from '../fixtures';
import { Page } from '@playwright/test';
import {
  BASE, Lang, LANG_LABEL, SCRIPT, acceptCookies, autoAcceptCookies, signIn, setAccountLanguage, getAccountLanguage,
  setLocaleCookie, localeCookie, htmlLangDir, chooseLanguageInSettings, openAppearance, uiTextLines,
  untranslatedFor, rawKeys, toAsciiDigits, attachJson, attachShot, hasHorizontalScroll, overflowingLabels,
} from '../helpers/prism';

const SIGNED_OUT = { cookies: [], origins: [] };
const sev = (s: string) => ({ type: 'severity', description: s });

// The cookie-consent bar can cover buttons; accept it whenever it appears.
test.beforeEach(async ({ page }) => autoAcceptCookies(page));

/** Puts the shared account back to English after every signed-in test. */
async function resetToEnglish(page: Page) {
  try {
    if (!page.url().startsWith(BASE)) await page.goto('/chat');
    await setAccountLanguage(page, 'en');
  } catch { /* signed-out page: nothing to reset */ }
}

async function gotoAs(page: Page, lang: Lang, url: string) {
  await setAccountLanguage(page, lang);
  await page.goto(url);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}

// =====================================================================================
// Signed-out: first visit, footer switcher, legal pages, errors, cookie tampering
// =====================================================================================
test.describe('Signed out', () => {
  test.use({ storageState: SIGNED_OUT });

  test.describe('Arabic browser', () => {
    test.use({ locale: 'ar' });
    test('LNG-001 First visit with an Arabic browser opens Arabic, right to left', { annotation: sev('High') }, async ({ page }, ti) => {
      await page.goto('/');
      const { lang, dir } = await htmlLangDir(page);
      await attachShot(page, ti, 'landing-ar');
      expect(lang).toBe('ar');
      expect(dir).toBe('rtl');
      expect(new URL(page.url()).pathname, 'URL should have no language prefix').toBe('/');
    });
  });

  test.describe('German browser', () => {
    test.use({ locale: 'de-DE' });
    test('LNG-002 Unsupported browser language (German) falls back to English', { annotation: sev('Medium') }, async ({ page }) => {
      const res = await page.goto('/');
      expect(res?.status()).toBeLessThan(400);
      const { lang, dir } = await htmlLangDir(page);
      expect(lang).toBe('en');
      expect(dir).toBe('ltr');
      expect(rawKeys(await uiTextLines(page)), 'no raw translation keys').toEqual([]);
    });
  });

  test.describe('French (Canada) weighted browser', () => {
    test.use({ locale: 'fr-CA', extraHTTPHeaders: { 'Accept-Language': 'fr-CA,fr;q=0.9,en;q=0.5' } });
    test('LNG-003 Regional/weighted browser language (fr-CA,fr;q=0.9,en;q=0.5) picks French', { annotation: sev('Low') }, async ({ page }) => {
      await page.goto('/');
      expect((await htmlLangDir(page)).lang).toBe('fr');
    });
  });

  test('LNG-004 Footer language switcher changes the whole site and the choice is kept', { annotation: sev('High') }, async ({ page, context }, ti) => {
    await page.goto('/');
    await acceptCookies(page);
    expect((await htmlLangDir(page)).lang).toBe('en');
    await page.getByRole('contentinfo').getByRole('group').filter({ has: page.getByRole('button', { name: 'Français' }) })
      .getByRole('button', { name: 'Français' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

    await page.reload();
    expect.soft((await htmlLangDir(page)).lang, 'after reload').toBe('fr');

    const pages: Record<string, unknown> = {};
    for (const path of ['/pricing', '/terms', '/help']) {
      const res = await page.goto(path);
      const status = res?.status() ?? 0;
      const { lang } = await htmlLangDir(page);
      pages[path] = { status, lang };
      expect.soft(status, `${path} should load (HTTP status)`).toBeLessThan(400);
      expect.soft(lang, `${path} should be French`).toBe('fr');
    }
    await attachJson(ti, 'pages', pages);

    const c = await localeCookie(context);
    expect(c?.value, 'NEXT_LOCALE cookie').toBe('fr');
    const days = ((c?.expires ?? 0) - Date.now() / 1000) / 86400;
    await attachJson(ti, 'cookie', { ...c, daysUntilExpiry: Math.round(days) });
    expect(days, 'cookie should expire in about 1 year').toBeGreaterThan(350);
    expect(days).toBeLessThan(380);
  });

  test('LNG-018 Error messages are translated (wrong password)', { annotation: [sev('High'),
    { type: 'note', description: 'Uses a non-existent email so the real test account is never locked. "Expired code" and "file too large" stay manual.' }] },
  async ({ page, context }, ti) => {
    const messages: Record<string, string> = {};
    for (const lang of ['en', 'bn', 'ar', 'fr'] as Lang[]) {
      await setLocaleCookie(context, lang);
      await page.goto('/login');
      await acceptCookies(page);
      await page.locator('input[type="email"], input[name="email"], input[autocomplete="username"]').first()
        .fill(`qa.lang.nobody.${Date.now()}@example.com`);
      await page.locator('input[type="password"]').fill('WrongPass#1');
      await page.locator('main button[type="submit"]').first().click();
      const alert = page.getByRole('alert').filter({ hasText: /\S{3,}/ }).first();
      await expect(alert).toBeVisible();
      messages[lang] = (await alert.innerText()).trim();
    }
    await attachJson(ti, 'error-messages', messages);
    for (const lang of ['bn', 'ar', 'fr'] as Lang[]) {
      const m = messages[lang];
      expect.soft(m, `${lang}: no raw error code`).not.toMatch(/^[a-z]+(_[a-z]+)+$|invalid_credentials|code_/);
      expect.soft(m, `${lang}: must not be the English message`).not.toBe(messages.en);
      if (lang === 'bn') expect.soft(m).toMatch(SCRIPT.bengali);
      if (lang === 'ar') expect.soft(m).toMatch(SCRIPT.arabic);
    }
  });

  test('LNG-019 Terms and Privacy show the full text in every language', { annotation: sev('Medium') }, async ({ page, context }, ti) => {
    const result: Record<string, unknown> = {};
    for (const path of ['/terms', '/privacy']) {
      await setLocaleCookie(context, 'en');
      await page.goto(path);
      const enText = await page.locator('main').innerText();
      expect(enText).toMatch(/Last updated/i);
      for (const lang of ['bn', 'ar', 'fr'] as Lang[]) {
        await setLocaleCookie(context, lang);
        await page.goto(path);
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        const t = await page.locator('main').innerText();
        const leftovers = ['Last updated', 'Back to Prism'].filter(s => t.includes(s));
        result[`${path} ${lang}`] = { length: t.length, englishLength: enText.length, leftovers };
        expect.soft(leftovers, `${path} ${lang}: labels translated`).toEqual([]);
        expect.soft(t.length, `${path} ${lang}: full text present`).toBeGreaterThan(enText.length * 0.5);
        if (lang === 'bn') expect.soft(t).toMatch(SCRIPT.bengali);
        if (lang === 'ar') expect.soft(t).toMatch(SCRIPT.arabic);
        const enParas = enText.split('\n').filter(l => l.length > 80);
        const same = enParas.filter(p => t.includes(p));
        expect.soft(same.length, `${path} ${lang}: English paragraphs left`).toBe(0);
      }
    }
    await attachJson(ti, 'legal-pages', result);
  });

  test('LNG-024 Tampered language cookie falls back to English with no error or script run', { annotation: sev('Medium') }, async ({ page, context }) => {
    let dialogFired = false;
    page.on('dialog', d => { dialogFired = true; d.dismiss(); });
    for (const value of ['xx', '<script>alert(1)</script>']) {
      await context.clearCookies();
      try {
        await setLocaleCookie(context, value);
      } catch {
        await setLocaleCookie(context, encodeURIComponent(value));
      }
      const res = await page.goto('/');
      expect.soft(res?.status() ?? 0, `cookie=${value}: no error page`).toBeLessThan(400);
      expect.soft((await htmlLangDir(page)).lang, `cookie=${value}: English`).toBe('en');
      const html = await page.content();
      expect.soft(html.includes('<script>alert(1)</script>'), 'cookie value not echoed into the page').toBeFalsy();
    }
    await page.waitForTimeout(1000);
    expect(dialogFired, 'no script ran (no alert dialog)').toBeFalsy();
  });
});

// =====================================================================================
// Signed in (shared PAID-M account). Every test leaves the account in English.
// =====================================================================================
test.describe('Signed in', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await setAccountLanguage(page, 'en');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
  test.afterEach(async ({ page }) => resetToEnglish(page));

  test('LNG-005 Settings > Appearance > Language switches the whole app at once', { annotation: sev('High') }, async ({ page }, ti) => {
    await page.evaluate(() => ((window as any).__noReload = true));
    const englishLabels = ['New chat', 'Search chats', 'Prompt Lab', 'ImageLab', 'Projects', 'Account menu', 'See usage',
      'Manage', 'Message', 'Settings', 'Account', 'Devices', 'Usage', 'Appearance', 'Models', 'Privacy', 'Notifications',
      'Help & Support', 'Today', 'This cycle', 'Close settings'];

    const dialog = await chooseLanguageInSettings(page, 'bn');
    expect(await page.evaluate(() => (window as any).__noReload), 'switched without a page reload').toBe(true);

    // Give the screen up to 10 s to re-render in the new language.
    await expect(dialog.getByRole('heading').first(), 'Settings title switches to Bangla').toHaveText(SCRIPT.bengali, { timeout: 10_000 });
    const settingsText = await uiTextLines(page, '[role="dialog"]');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('complementary').getByRole('button').nth(1)).toHaveText(SCRIPT.bengali, { timeout: 10_000 });
    const appText = await uiTextLines(page);
    await attachShot(page, ti, 'app-bn');

    const leftovers = [...new Set([...settingsText, ...appText])].filter(t => englishLabels.includes(t));
    await attachJson(ti, 'english-left', leftovers);
    expect(leftovers, 'no English left on sidebar, composer, Settings, usage card').toEqual([]);
    expect(appText.join(' ')).toMatch(SCRIPT.bengali);
  });

  test('LNG-006 After sign-in, the language saved on the account wins over the cookie', { annotation: sev('High') }, async ({ page, browser }) => {
    await setAccountLanguage(page, 'bn');
    // "Sign out" = a fresh browser with no session.
    const ctx = await browser.newContext({ storageState: SIGNED_OUT });
    const p = await ctx.newPage();
    try {
      await p.goto(BASE + '/');
      await acceptCookies(p);
      await p.getByRole('contentinfo').getByRole('button', { name: 'Français' }).click();
      await expect(p.locator('html')).toHaveAttribute('lang', 'fr');
      expect((await localeCookie(ctx))?.value).toBe('fr');
      await signIn(p);
      await expect(p.locator('html')).toHaveAttribute('lang', 'bn');
      expect((await localeCookie(ctx))?.value, 'cookie updated to Bangla').toBe('bn');
    } finally {
      await ctx.close();
    }
  });

  test('LNG-007 Account language follows the user to a second browser', { annotation: sev('Medium') }, async ({ page, browser }) => {
    await chooseLanguageInSettings(page, 'ar');
    const ctx = await browser.newContext({ storageState: SIGNED_OUT, locale: 'en-US' });
    const p = await ctx.newPage();
    try {
      await signIn(p);
      await expect(p.locator('html')).toHaveAttribute('lang', 'ar');
      await expect(p.locator('html')).toHaveAttribute('dir', 'rtl');
    } finally {
      await ctx.close();
    }
  });

  test('LNG-008 Failed language save shows a toast and the app stays usable', { annotation: sev('Medium') }, async ({ page, context }, ti) => {
    await page.route('**/api/v1/me', r => (r.request().method() === 'PATCH' ? r.abort() : r.continue()));
    const dialog = await openAppearance(page);
    await dialog.getByRole('button', { name: /^Language\s*:/ }).click();
    await page.getByRole('option', { name: 'Français' }).click();

    const toast = page.locator('[role="status"], [aria-live]').filter({ hasText: /enregistr|could not|couldn.t|failed|erreur/i }).first();
    await expect(toast, 'toast says the language could not be saved').toBeVisible();
    await attachJson(ti, 'toast', await toast.innerText());
    await attachShot(page, ti, 'toast');

    await page.unroute('**/api/v1/me');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('textbox').first(), 'app still usable').toBeVisible();
    await page.reload();
    expect(await getAccountLanguage(page), 'account language unchanged after reload').toBe('en');
    await attachJson(ti, 'after-reload', { htmlLang: (await htmlLangDir(page)).lang, cookie: (await localeCookie(context))?.value });
  });

  test('LNG-009 Arabic mirrors every main screen correctly', { annotation: [sev('High'),
    { type: 'note', description: 'Checks dir, sidebar side, text direction and sideways scroll automatically. Arrow-icon mirroring is checked from the attached screenshots.' }] },
  async ({ page }, ti) => {
    await setAccountLanguage(page, 'ar');
    const report: Record<string, unknown> = {};
    const screens = ['/chat', '/packages', '/billing', '/prompt-lab', '/studio', '/avatars', '/projects'];
    for (const path of screens) {
      await page.goto(path);
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(1200);
      const vw = page.viewportSize()!.width;
      const { dir } = await htmlLangDir(page);
      const aside = page.getByRole('complementary').first();
      const box = (await aside.isVisible().catch(() => false)) ? await aside.boundingBox() : null;
      const mainDir = await page.locator('main').first().evaluate(e => getComputedStyle(e).direction).catch(() => 'n/a');
      const sideways = await hasHorizontalScroll(page);
      report[path] = { dir, mainDir, sidebarX: box?.x, sideways };
      expect.soft(dir, `${path}: dir=rtl`).toBe('rtl');
      expect.soft(mainDir, `${path}: text runs right to left`).toBe('rtl');
      if (box) expect.soft(box.x, `${path}: sidebar on the right`).toBeGreaterThan(vw / 2);
      expect.soft(sideways, `${path}: no sideways scroll / overlap`).toBeFalsy();
      await attachShot(page, ti, `ar${path.replace(/\//g, '-')}`);
    }
    // Settings window and Mode (Single/Multi) sheet
    await page.goto('/chat');
    await openAppearance(page);
    await attachShot(page, ti, 'ar-settings');
    await page.keyboard.press('Escape');
    await page.locator('main').getByRole('button').filter({ hasText: /GPT|Claude|Gemini|Grok|DeepSeek|تلقائي/ }).first().click();
    await page.getByRole('dialog').getByRole('tab').last().click(); // Multi model
    await attachShot(page, ti, 'ar-multi-chat-sheet');
    await attachJson(ti, 'rtl-checks', report);
  });

  test.describe('Phone width', () => {
    test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    test('LNG-010 Arabic works at phone width (375px)', { annotation: sev('Medium') }, async ({ page }, ti) => {
      await setAccountLanguage(page, 'ar');
      await page.goto('/chat');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      expect.soft(await hasHorizontalScroll(page), 'chat: no sideways scroll').toBeFalsy();

      // Drawer: "Open menu" is the first button in main
      await page.locator('main').getByRole('button').first().click();
      const drawer = page.getByRole('complementary').or(page.getByRole('dialog')).first();
      await expect(drawer).toBeVisible();
      await page.waitForTimeout(500);
      const box = await drawer.boundingBox();
      await attachShot(page, ti, 'drawer');
      expect.soft(box!.x + box!.width, 'drawer opens from the right edge').toBeGreaterThan(375 - 5);
      await page.keyboard.press('Escape');

      await page.goto('/chat');
      await openAppearance(page).catch(async () => {
        await page.locator('main').getByRole('button').first().click();
        await openAppearance(page);
      });
      expect.soft(await hasHorizontalScroll(page), 'settings: no sideways scroll').toBeFalsy();
      expect.soft(await overflowingLabels(page, '[role="dialog"]'), 'settings: every button fits').toEqual([]);
      await attachShot(page, ti, 'settings-375');
      await page.keyboard.press('Escape');

      await page.goto('/chat');
      await page.locator('main').getByRole('button').filter({ hasText: /GPT|Claude|Gemini|Grok|DeepSeek|تلقائي/ }).first().click();
      await page.getByRole('dialog').getByRole('tab').last().click();
      expect.soft(await hasHorizontalScroll(page), 'multi chat sheet: no sideways scroll').toBeFalsy();
      await attachShot(page, ti, 'multi-375');
    });
  });

  test('LNG-011 English words, numbers and code inside Arabic text show in the right order', { tag: '@ai', annotation: [sev('Medium'),
    { type: 'note', description: 'Sends one real prompt (uses tokens).' }] }, async ({ page }, ti) => {
    test.setTimeout(180_000);
    await gotoAs(page, 'ar', '/chat');
    await page.getByRole('textbox').first().fill('اشرح الدالة print في Python مع مثال كود قصير من سطرين');
    await page.keyboard.press('Enter');
    const pre = page.locator('main pre').first();
    await expect(pre).toBeVisible({ timeout: 120_000 });
    await page.waitForTimeout(3000);
    const codeDir = await pre.evaluate(e => getComputedStyle(e).direction);
    // The answer pane is the region that holds the code block.
    const answer = page.getByRole('main').getByRole('region').filter({ has: page.locator('pre') }).first();
    const answerDir = await answer.locator('p').first().evaluate(e => getComputedStyle(e).direction);
    await attachShot(page, ti, 'arabic-answer');
    await attachJson(ti, 'directions', { codeDir, answerParagraphDir: answerDir });
    expect.soft(codeDir, 'code block reads left to right').toBe('ltr');
    expect.soft(answerDir, 'Arabic answer runs right to left').toBe('rtl');
  });

  test('LNG-012 Digits follow the language (Bangla ০১২, Arabic ٠١٢, English/French 0 1 2)', { annotation: sev('Medium') }, async ({ page }, ti) => {
    const values: Record<string, string> = {};
    for (const lang of ['en', 'bn', 'ar', 'fr'] as Lang[]) {
      await gotoAs(page, lang, '/billing');
      // Sidebar plan usage card: "This cycle: 1.1M left · Basic"
      const meter = page.getByRole('complementary').getByRole('meter').nth(1);
      await expect(meter).toBeVisible();
      const text = (await meter.getAttribute('aria-label')) || (await meter.innerText());
      values[lang] = text;
      const nums = text.replace(/[^\d০-৯٠-٩]/g, '');
      if (lang === 'bn') { expect.soft(nums, 'bn digits').toMatch(SCRIPT.bengaliDigit); expect.soft(nums).not.toMatch(SCRIPT.latinDigit); }
      if (lang === 'ar') { expect.soft(nums, 'ar digits').toMatch(SCRIPT.arabicDigit); expect.soft(nums).not.toMatch(SCRIPT.latinDigit); }
      if (lang === 'en' || lang === 'fr') expect.soft(nums, `${lang} digits`).toMatch(/^[0-9]+$/);
    }
    await attachJson(ti, 'usage-text', values);
    const numeric = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, toAsciiDigits(v).replace(/[^0-9]/g, '')]));
    await attachJson(ti, 'numbers-normalised', numeric);
    expect(new Set(Object.values(numeric)).size, 'same values in every language').toBe(1);
  });

  test('LNG-013 Dates and chat date groups are translated', { annotation: [sev('Medium'),
    { type: 'note', description: 'Relative times like "5m ago" are not shown on the screens reached here; checked: sidebar groups + Billing dates.' }] },
  async ({ page }, ti) => {
    const out: Record<string, unknown> = {};
    for (const lang of ['en', 'bn', 'ar', 'fr'] as Lang[]) {
      await gotoAs(page, lang, '/chat');
      await expect(page.getByRole('complementary').getByRole('heading', { level: 2 }).first()).toBeVisible();
      const groups = await page.getByRole('complementary').getByRole('heading', { level: 2 }).allInnerTexts();
      await page.goto('/billing');
      const firstDate = await page.locator('main table tbody tr td').first().innerText().catch(() => '');
      out[lang] = { groups, firstDate };
    }
    await attachJson(ti, 'dates', out);
    const en = out.en as { groups: string[]; firstDate: string };
    for (const lang of ['bn', 'ar', 'fr'] as Lang[]) {
      const o = out[lang] as { groups: string[]; firstDate: string };
      for (const g of o.groups) expect.soft(en.groups, `${lang}: group "${g}" translated`).not.toContain(g);
      if (en.firstDate) expect.soft(o.firstDate, `${lang}: billing date localised`).not.toBe(en.firstDate);
      if (lang === 'bn') expect.soft(o.firstDate).toMatch(SCRIPT.bengali);
      if (lang === 'ar') expect.soft(o.firstDate).toMatch(SCRIPT.arabic);
    }
  });

  test('LNG-014 No screen shows a missing translation or a raw text key', { annotation: [sev('High'),
    { type: 'note', description: 'Run with the PAID-M account only; FREE-NEW screens (locked composer) need a second account.' }] },
  async ({ page }, ti) => {
    test.setTimeout(300_000);
    const screens = ['/chat', '/packages', '/billing', '/prompt-lab', '/studio', '/avatars', '/projects', '/help', '/terms'];

    async function collect(lang: Lang) {
      await setAccountLanguage(page, lang);
      const map: Record<string, string[]> = {};
      for (const s of screens) {
        await page.goto(s);
        await page.waitForTimeout(1500);
        map[s] = await uiTextLines(page);
      }
      await page.goto('/chat');
      const dialog = await openAppearance(page);
      const tabs = dialog.getByRole('navigation').getByRole('button');
      const n = await tabs.count();
      for (let i = 0; i < n; i++) {
        await tabs.nth(i).click();
        await page.waitForTimeout(600);
        map[`settings#${i + 1}`] = await uiTextLines(page, '[role="dialog"]');
      }
      await page.keyboard.press('Escape');
      return map;
    }

    const en = await collect('en');
    const problems: Record<string, { english: string[]; rawKeys: string[] }> = {};
    for (const lang of ['bn', 'ar', 'fr'] as Lang[]) {
      const other = await collect(lang);
      for (const key of Object.keys(other)) {
        const english = untranslatedFor(lang, en[key] || [], other[key]);
        const keys = rawKeys(other[key]);
        if (english.length || keys.length) problems[`${lang} ${key}`] = { english, rawKeys: keys };
      }
    }
    await attachJson(ti, 'translation-problems', problems);
    expect(problems, 'every label translated, no raw keys').toEqual({});
  });

  test('LNG-015 Plans, benefits and usage labels from the backend are translated', { annotation: sev('High') }, async ({ page }, ti) => {
    async function plans(lang: Lang) {
      await gotoAs(page, lang, '/packages');
      await expect(page.locator('main h3').first()).toBeVisible();
      const items = await page.locator('main').getByRole('region').first().locator('h3, li, p').allInnerTexts();
      await page.goto('/chat');
      const dialog = await openAppearance(page);
      await dialog.getByRole('navigation').getByRole('button').nth(2).click(); // Usage
      await page.waitForTimeout(800);
      const usage = await uiTextLines(page, '[role="dialog"]');
      await page.keyboard.press('Escape');
      return { items: items.map(s => s.trim()).filter(Boolean), usage };
    }
    const en = await plans('en');
    const out: Record<string, unknown> = {};
    for (const lang of ['bn', 'ar', 'fr'] as Lang[]) {
      const o = await plans(lang);
      out[lang] = { planAndBenefitEnglish: untranslatedFor(lang, en.items, o.items), usageEnglish: untranslatedFor(lang, en.usage, o.usage) };
    }
    await attachJson(ti, 'untranslated', out);
    for (const lang of ['bn', 'ar', 'fr']) {
      const o = out[lang] as { planAndBenefitEnglish: string[]; usageEnglish: string[] };
      expect.soft(o.planAndBenefitEnglish, `${lang}: plan names & benefits`).toEqual([]);
      expect.soft(o.usageEnglish, `${lang}: Settings > Usage labels`).toEqual([]);
    }
  });

  test('LNG-016 Personas and ImageLab templates are shown in the user\'s language', { annotation: sev('Medium') }, async ({ page }, ti) => {
    async function grab(lang: Lang) {
      await gotoAs(page, lang, '/avatars');
      await page.waitForTimeout(1500);
      const personas = await page.locator('main button:has(img)').evaluateAll(es => es.map(e => (e as HTMLElement).innerText.trim()));
      await page.goto('/studio');
      await page.waitForTimeout(1500);
      const templates = await page.locator('main h2, main a[href*="/studio/templates/"]').allInnerTexts();
      return { personas, templates: templates.map(t => t.trim()).filter(Boolean) };
    }
    const en = await grab('en');
    const out: Record<string, unknown> = { en };
    for (const lang of ['bn', 'fr'] as Lang[]) {
      const o = await grab(lang);
      const fallbackPersonas = o.personas.filter(t => en.personas.includes(t));
      const fallbackTemplates = o.templates.filter(t => en.templates.includes(t));
      out[lang] = { personas: o.personas.length, translatedPersonas: o.personas.length - fallbackPersonas.length, englishFallbackPersonas: fallbackPersonas,
        templates: o.templates.length, translatedTemplates: o.templates.length - fallbackTemplates.length, englishFallbackTemplates: fallbackTemplates };
      expect.soft(o.personas.length, `${lang}: personas load`).toBeGreaterThan(0);
      expect.soft(o.templates.length, `${lang}: templates load`).toBeGreaterThan(0);
      expect.soft(rawKeys([...o.personas, ...o.templates]), `${lang}: no raw keys`).toEqual([]);
      expect.soft(o.personas.length - fallbackPersonas.length, `${lang}: personas are translated`).toBeGreaterThan(0);
      expect.soft(o.templates.length - fallbackTemplates.length, `${lang}: templates are translated`).toBeGreaterThan(0);
    }
    await attachJson(ti, 'personas-templates', out);
  });

  test.fixme('LNG-017 Bell notices and announcements arrive in the user\'s language', { annotation: [sev('Medium'),
    { type: 'blocked', description: 'Needs an ADMIN-SA account to send an announcement. Manual.' }] }, async () => {});

  test('LNG-020 The model replies in Bangla and the chat title is in Bangla', { tag: '@ai', annotation: [sev('Medium'),
    { type: 'note', description: 'Sends one real prompt (uses tokens).' }] }, async ({ page }, ti) => {
    test.setTimeout(180_000);
    await gotoAs(page, 'bn', '/chat');
    await page.getByRole('textbox').first().fill('বাংলাদেশের রাজধানী কী?');
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/chat\/[0-9a-f-]+/, { timeout: 60_000 });
    // The model's answer pane is a region in main that contains paragraphs.
    const pane = page.getByRole('main').getByRole('region').filter({ has: page.locator('p') }).first();
    await expect(pane.locator('p').first()).toBeVisible({ timeout: 120_000 });
    await page.waitForTimeout(6000); // let the answer and the AI title finish
    const answer = await pane.locator('p').allInnerTexts();
    const chatId = new URL(page.url()).pathname.split('/').pop()!;
    const title = await page.locator(`a[href="/chat/${chatId}"]`).first().innerText().catch(() => '');
    const bnRatio = (s: string) => (s.match(/[ঀ-৿]/g) || []).length / Math.max(1, (s.match(/\p{L}/gu) || []).length);
    await attachJson(ti, 'answer', { answer, title, answerBengaliRatio: bnRatio(answer.join(' ')), titleBengaliRatio: bnRatio(title) });
    await attachShot(page, ti, 'bangla-answer');
    expect.soft(bnRatio(answer.join(' ')), 'answer is in Bangla').toBeGreaterThan(0.6);
    expect.soft(bnRatio(title), `chat title "${title}" is in Bangla`).toBeGreaterThan(0.6);
  });

  test.fixme('LNG-021 System emails stay in English whatever the app language', { annotation: [sev('Low'),
    { type: 'blocked', description: 'Needs a new sign-up and access to its email inbox. Manual.' }] }, async () => {});

  test('LNG-022 Long French and Bangla labels do not break buttons or menus', { annotation: [sev('Low'),
    { type: 'note', description: 'Locked composer needs a FREE-NEW account; not covered here.' }] }, async ({ page }, ti) => {
    const out: Record<string, string[]> = {};
    for (const lang of ['fr', 'bn'] as Lang[]) {
      await gotoAs(page, lang, '/chat');
      // Mode sheet
      await page.locator('main').getByRole('button').filter({ hasText: /GPT|Claude|Gemini|Grok|DeepSeek/ }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      out[`${lang} mode-sheet`] = await overflowingLabels(page, '[role="dialog"]');
      await attachShot(page, ti, `${lang}-mode-sheet`);
      await page.keyboard.press('Escape');
      // Settings tabs
      const dialog = await openAppearance(page);
      const tabs = dialog.getByRole('navigation').getByRole('button');
      for (let i = 0; i < (await tabs.count()); i++) {
        await tabs.nth(i).click();
        await page.waitForTimeout(400);
        const bad = await overflowingLabels(page, '[role="dialog"]');
        if (bad.length) out[`${lang} settings#${i + 1}`] = bad;
      }
      await attachShot(page, ti, `${lang}-settings`);
      await page.keyboard.press('Escape');
      // Packages cards
      await page.goto('/packages');
      await page.waitForTimeout(1500);
      out[`${lang} packages`] = await overflowingLabels(page, 'main');
      await attachShot(page, ti, `${lang}-packages`);
    }
    const problems = Object.fromEntries(Object.entries(out).filter(([, v]) => v.length));
    await attachJson(ti, 'overflowing-labels', problems);
    expect(problems, 'no text outside buttons').toEqual({});
  });

});
