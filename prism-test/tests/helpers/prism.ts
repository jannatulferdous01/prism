import { Page, BrowserContext, expect, TestInfo } from '@playwright/test';

export const BASE = process.env.PRISM_BASE_URL || 'https://st-app.useprismai.com';
export type Lang = 'en' | 'bn' | 'ar' | 'fr';
export const LANGS: Lang[] = ['en', 'bn', 'ar', 'fr'];

/** Native names shown in the language pickers. */
export const LANG_LABEL: Record<Lang, string> = {
  en: 'English',
  bn: 'বাংলা',
  ar: 'العربية',
  fr: 'Français',
};

export const SCRIPT = {
  bengali: /[ঀ-৿]/,
  arabic: /[؀-ۿ]/,
  latinDigit: /[0-9]/,
  bengaliDigit: /[০-৯]/,
  arabicDigit: /[٠-٩]/,
};

// ---------- auth ----------

/** The cookie-consent bar, found by its "Learn more" link so it works in every language. */
const cookieBar = (page: Page) =>
  page.locator('[role="region"]').filter({ has: page.locator('a[href="/privacy#cookies"]') });

/** Clicks "Accept all" (last button) on the cookie bar whenever it gets in the way. */
export async function autoAcceptCookies(page: Page) {
  await page.addLocatorHandler(cookieBar(page), async (bar) => {
    await bar.getByRole('button').last().click();
  });
}

export async function acceptCookies(page: Page) {
  const btn = cookieBar(page).getByRole('button').last();
  if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => {});
}

/** Signs in through the real login form (works in any UI language). */
export async function signIn(page: Page) {
  await autoAcceptCookies(page).catch(() => {}); // already registered is fine
  await page.goto(BASE + '/login');
  await acceptCookies(page);
  await page.locator('input[type="email"], input[name="email"], input[autocomplete="username"]').first()
    .fill(process.env.PRISM_EMAIL!);
  await page.locator('input[type="password"]').fill(process.env.PRISM_PASSWORD!);
  await page.locator('main button[type="submit"]').first().click();
  await page.waitForURL(/\/chat/, { timeout: 45_000 });
}

// ---------- language ----------

/** Saves the account language through the API and aligns the cookie. Used for setup/cleanup only. */
export async function setAccountLanguage(page: Page, lang: Lang) {
  const res = await page.request.patch(`${BASE}/api/v1/me`, {
    data: { language: lang },
    headers: { Origin: BASE, Referer: `${BASE}/chat` },
  });
  expect(res.ok(), `PATCH /api/v1/me language=${lang} -> ${res.status()}`).toBeTruthy();
  await setLocaleCookie(page.context(), lang);
}

export async function getAccountLanguage(page: Page): Promise<string> {
  const res = await page.request.get(`${BASE}/api/v1/me`);
  return (await res.json()).data.language;
}

export async function setLocaleCookie(ctx: BrowserContext, value: string) {
  await ctx.addCookies([{ name: 'NEXT_LOCALE', value, url: BASE }]);
}

export async function localeCookie(ctx: BrowserContext) {
  return (await ctx.cookies(BASE)).find(c => c.name === 'NEXT_LOCALE');
}

export async function htmlLangDir(page: Page) {
  return {
    lang: await page.locator('html').getAttribute('lang'),
    dir: (await page.locator('html').getAttribute('dir')) || 'ltr',
  };
}

/** Opens Settings > Appearance. Works in any UI language by using position, not text. */
export async function openAppearance(page: Page) {
  // Account menu is the last button in the sidebar.
  await page.getByRole('complementary').getByRole('button').last().click();
  await page.getByRole('menuitem').first().click(); // "Settings"
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // Appearance is the 4th section: Account, Devices, Usage, Appearance...
  await dialog.getByRole('navigation').getByRole('button').nth(3).click();
  return dialog;
}

/** Changes the language from Settings > Appearance > Language like a user would. */
export async function chooseLanguageInSettings(page: Page, lang: Lang) {
  const dialog = await openAppearance(page);
  await dialog.getByRole('button', { name: /^(Language|ভাষা|اللغة|Langue)\s*:/ }).click();
  await page.getByRole('option', { name: LANG_LABEL[lang] }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  return dialog;
}

// ---------- text inspection ----------

/** Visible text lines on the page, skipping user content (chat titles, prompt cards, chat panes). */
export async function uiTextLines(page: Page, root = 'body'): Promise<string[]> {
  return page.locator(root).first().evaluate((el) => {
    const skip = 'a[href^="/chat/"], article, [role="region"][aria-label$="pane"], pre, code, script, style, [aria-hidden="true"]';
    const out = new Set<string>();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const parent = (n as Text).parentElement;
      if (!parent || parent.closest(skip)) continue;
      const r = parent.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) out.add(t);
    }
    // Accessible names of buttons too (icon buttons have no text).
    el.querySelectorAll('button[aria-label], [role="button"][aria-label]').forEach(b => {
      if (!b.closest(skip)) out.add((b.getAttribute('aria-label') || '').trim());
    });
    return [...out].filter(Boolean);
  });
}

/** Words that may legitimately stay in English in every language. */
const ALLOWED_ENGLISH = new RegExp(
  [
    'Prism', 'ChatGPT', 'GPT', 'Claude', 'Gemini', 'Grok', 'DeepSeek', 'Perplexity', 'Sonar', 'OpenAI',
    'Anthropic', 'xAI', 'Google', 'Facebook', 'bKash', 'Stripe', 'BDT', 'USD', 'PDF', 'DOCX', 'XLSX',
    'PPTX', 'CSV', 'SSO', 'RBAC', 'Okta', 'Entra', 'kakon', '@', 'Mini', 'Flash', 'Haiku', 'Sonnet', 'Opus',
    'Nano Banana', 'Farnas', // model name; admin-created plan name
    'Chrome', 'Firefox', 'Safari', 'Edge', 'Windows', 'macOS', 'Android', 'iOS', 'Dhaka', // device / place names
    'Newton', 'Einstein', 'Nazrul', 'Holmes', 'Gopal', // persona proper names
  ].join('|'),
  'i',
);

/** Words spelled the same in English and French — not a missing translation. */
const SAME_IN_FRENCH = new Set(['Consensus', 'Avatars', 'Notifications', 'Nature', 'Solitude', 'Portraits', 'Message', 'Sessions', 'Support', 'Description', 'Notification',
  'Date', 'Total', 'Style', 'Actions', '1. Introduction', 'Introduction']);

/** Lines identical to English, minus words that are legitimately the same in `lang`. */
export function untranslatedFor(lang: string, english: string[], other: string[]) {
  return untranslated(english, other).filter(t => !(lang === 'fr' && SAME_IN_FRENCH.has(t)));
}

/** Lines that are identical to the English page and look like real English UI text. */
export function untranslated(english: string[], other: string[]): string[] {
  const en = new Set(english);
  return other.filter(t =>
    en.has(t) &&
    /[A-Za-z]{3,}/.test(t) &&                 // has an English word
    !ALLOWED_ENGLISH.test(t) &&                // not a brand / model name
    !/^[\W\d_]+$/.test(t) &&                   // not just symbols/numbers
    !/^⌘|⏎$/.test(t),
  );
}

/** Raw i18n keys like "settings.title" or "errors.code_expired". */
export function rawKeys(lines: string[]): string[] {
  return lines.filter(t => /^[a-z][a-zA-Z0-9]*(?:[._][a-zA-Z0-9]+){1,}$/.test(t) && !/\.(com|bd|ai|app|io)$/.test(t));
}

/** Converts Bengali / Arabic digits to 0-9 so values can be compared across languages. */
export function toAsciiDigits(s: string) {
  return s
    .replace(/[০-৯]/g, d => String(d.charCodeAt(0) - 0x09e6))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660));
}

export async function attachJson(testInfo: TestInfo, name: string, data: unknown) {
  await testInfo.attach(name, { body: JSON.stringify(data, null, 2), contentType: 'application/json' });
}

export async function attachShot(page: Page, testInfo: TestInfo, name: string) {
  await testInfo.attach(name, { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });
}

/** True if the page scrolls sideways. */
export async function hasHorizontalScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
}

/** Buttons / tabs whose text spills outside their box or is clipped. */
export async function overflowingLabels(page: Page, root = 'body') {
  return page.locator(root).first().evaluate((el) => {
    const bad: string[] = [];
    el.querySelectorAll('button, [role="tab"], [role="option"], a[class*="button"], [role="menuitem"]').forEach(b => {
      const h = b as HTMLElement;
      const r = h.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const text = (h.innerText || '').trim();
      if (!text) return;
      const clipped = h.scrollWidth > h.clientWidth + 2 && getComputedStyle(h).overflowX !== 'visible';
      const range = document.createRange();
      range.selectNodeContents(h);
      const tr = range.getBoundingClientRect();
      const spills = tr.width > 0 && (tr.left < r.left - 2 || tr.right > r.right + 2);
      if (clipped || spills) bad.push(text.slice(0, 60));
    });
    return bad;
  });
}
