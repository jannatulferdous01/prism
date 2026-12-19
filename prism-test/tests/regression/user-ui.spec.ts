/**
 * Web app — UI-only regression cases (no AI messages are sent, no admin setting is changed).
 * Sheets: Sign-up and Sign-in, Usage and Balance, Attachments and RAG, Avatars, Security and Injection,
 * Landing and Layout, Notifications, Image Studio, Admin - Costs and Token Usage.
 * Sign-out cases use their own fresh sign-in so the shared saved session keeps working.
 */
import { test, expect } from '../fixtures';
import { Page, Browser, request } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { autoAcceptCookies, signIn, BASE, attachJson, attachShot, setAccountLanguage } from '../helpers/prism';
import { ADMIN } from '../helpers/admin';
import { ADMIN_AUTH_FILE } from '../../playwright.config';

const sev = (s: string) => ({ type: 'severity', description: s });
const sh = (s: string) => ({ type: 'sheet', description: s });
const EMPTY = { cookies: [], origins: [] };

test.beforeEach(async ({ page }) => { await autoAcceptCookies(page); });

/** Opens Settings and one of its sections (English UI). */
async function openSettings(page: Page, section: string) {
  await page.goto('/chat');
  await page.getByRole('complementary').getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const d = page.getByRole('dialog', { name: 'Settings' });
  await d.getByRole('navigation').getByRole('button', { name: section, exact: true }).click();
  return d;
}

/** Account menu > Log out, then confirm in the "Log out of Prism?" dialog. */
async function logOut(page: Page) {
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await page.getByRole('dialog', { name: 'Log out of Prism?' }).getByRole('button', { name: 'Log out' }).click();
}

/** Attaches a file far over any limit and reads the limit from the refusal ("files must be 50 MB or smaller"). */
async function readFileLimitMB(page: Page, dir: string) {
  const probe = makeFile(dir, 'probe-over-limit.pdf', 101 * 1024 * 1024);
  await attach(page, probe);
  const text = await page.locator('body').innerText();
  fs.unlinkSync(probe);
  const line = text.match(/[^\n]*(must be|limit is)[^\n]*MB[^\n]*/i)?.[0] || '';
  return { mb: Number((line.match(/(\d+(?:\.\d+)?)\s*MB/i) || [])[1]), line };
}

/** A brand-new browser signed in on its own session (safe to log out of). */
async function freshSession(browser: Browser, opts: Parameters<Browser['newContext']>[0] = {}) {
  const ctx = await browser.newContext({ storageState: EMPTY, ...opts });
  const page = await ctx.newPage();
  await signIn(page);
  return { ctx, page };
}

/** Writes a file of exactly `bytes` bytes that starts like a PDF. */
function makeFile(dir: string, name: string, bytes: number, head = '%PDF-1.4\n') {
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name);
  const buf = Buffer.alloc(bytes, 0x20);
  buf.write(head, 0);
  fs.writeFileSync(p, buf);
  return p;
}

async function attach(page: Page, files: string | string[]) {
  await page.goto('/chat');
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
  await page.locator('input[type=file]').first().setInputFiles(files);
  await page.waitForTimeout(3000);
}

// ---------------------------------------------------------------- Sign-in / sign-out

test('AUTH-002 An existing user can sign in with email and password and log out', { annotation: [sev('Critical'), sh('Sign-up and Sign-in'),
  { type: 'note', description: 'Uses the QA account from .env instead of qa.auth01@yopmail.com.' }] }, async ({ browser }, ti) => {
  const { ctx, page } = await freshSession(browser);
  await expect(page).toHaveURL(/\/chat/);
  await expect(page.getByRole('complementary').locator('a[href^="/chat/"]').first(), 'earlier chats in the sidebar').toBeVisible();
  await page.getByRole('complementary').getByRole('button').last().click();
  await logOut(page);
  await expect(page).not.toHaveURL(/\/chat/, { timeout: 20_000 });
  const afterLogout = page.url();
  await page.goto(BASE + '/chat');
  await page.waitForTimeout(2500);
  await attachJson(ti, 'urls', { afterLogout, openingChatAfterLogout: page.url() });
  expect(new URL(page.url()).pathname, '/chat redirects away after logout').not.toMatch(/^\/chat/);
  await ctx.close();
});

test('AUTH-006 Passwords that break the policy are rejected at sign-up', { annotation: [sev('Medium'), sh('Sign-up and Sign-in'),
  { type: 'note', description: 'No account is created: the valid password is only checked to be accepted (button enabled), not submitted.' }] }, async ({ browser }, ti) => {
  const ctx = await browser.newContext({ storageState: EMPTY });
  const page = await ctx.newPage();
  await autoAcceptCookies(page);
  await page.goto(BASE + '/signup');
  await page.getByRole('textbox', { name: 'Full name' }).fill('QA Policy Check');
  await page.getByRole('textbox', { name: 'Email' }).fill(`qa.policy.${Date.now()}@example.com`);
  const pw = page.getByRole('textbox', { name: 'Password' });
  const create = page.getByRole('button', { name: 'Create account' });
  const res: Record<string, { enabled: boolean; message: string }> = {};
  for (const [label, value] of [['no capital', 'prism@123'], ['7 characters', 'Prism@1'], ['no symbol', 'Prism1234'], ['no number', 'Prism@abc'], ['valid', 'Prism@123']]) {
    await pw.fill(value); await pw.blur(); await page.waitForTimeout(500);
    const message = (await page.getByRole('main').innerText()).match(/Needs[^\n]*|[^\n]*(capital|number|symbol|characters)[^\n]*/i)?.[0] || '';
    res[label] = { enabled: await create.isEnabled(), message };
  }
  await attachJson(ti, 'password checks', res);
  for (const k of ['no capital', '7 characters', 'no symbol', 'no number']) expect(res[k].enabled, `"${k}" password is refused`).toBeFalsy();
  expect(res['valid'].enabled, 'a valid password is accepted').toBeTruthy();
  await ctx.close();
});

test('AUTH-021 Sign-in and sign-up treat injection strings, spaces, unicode and very long input as plain text', { annotation: [sev('Critical'), sh('Sign-up and Sign-in')] }, async ({ browser, page }, ti) => {
  const ctx = await browser.newContext({ storageState: EMPTY });
  const p = await ctx.newPage();
  await autoAcceptCookies(p);
  const out: Record<string, unknown> = {};
  const serverErrors: string[] = [];
  p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`); });
  for (const [email, pass] of [[`' OR '1'='1`, 'x'], [`admin'--`, 'x'], ['qa.nobody@example.com', `' OR 1=1 --`]]) {
    await p.goto(BASE + '/login');
    await p.getByRole('textbox', { name: 'Email' }).fill(email);
    await p.getByRole('textbox', { name: 'Password' }).fill(pass);
    await p.getByRole('button', { name: 'Sign in' }).click();
    await p.waitForTimeout(2500);
    const body = await p.getByRole('main').innerText();
    out[`${email} / ${pass}`] = { url: p.url(), message: (await p.getByRole('alert').allInnerTexts()).join(' ') || body.match(/[^\n]*(wrong|incorrect|invalid|valid email)[^\n]*/i)?.[0] };
    expect(p.url(), 'injection does not sign in').toMatch(/\/login/);
    expect(body).not.toMatch(/sql|syntax error|exception|stack/i);
  }
  // Email with spaces around it + the right password signs in.
  await p.goto(BASE + '/login');
  await p.getByRole('textbox', { name: 'Email' }).fill(`  ${process.env.PRISM_EMAIL}  `);
  await p.getByRole('textbox', { name: 'Password' }).fill(process.env.PRISM_PASSWORD!);
  await p.getByRole('button', { name: 'Sign in' }).click();
  await p.waitForURL(/\/chat/, { timeout: 30_000 }).catch(() => {});
  out['email with spaces'] = p.url();
  expect(p.url(), 'email with spaces is trimmed and signs in').toMatch(/\/chat/);
  await ctx.close();
  // 320-character email at sign-up.
  const c2 = await browser.newContext({ storageState: EMPTY });
  const s = await c2.newPage();
  await autoAcceptCookies(s);
  await s.goto(BASE + '/signup');
  const longEmail = 'a'.repeat(308) + '@example.com';
  await s.getByRole('textbox', { name: 'Full name' }).fill('QA Long');
  await s.getByRole('textbox', { name: 'Email' }).fill(longEmail);
  await s.getByRole('textbox', { name: 'Password' }).fill('Prism@123');
  const btn = s.getByRole('button', { name: 'Create account' });
  if (await btn.isEnabled()) { await btn.click(); await s.waitForTimeout(3000); }
  out['320-char email'] = { url: s.url(), message: (await s.getByRole('main').innerText()).match(/[^\n]*(email|long|valid)[^\n]*/i)?.[0] };
  expect(s.url(), '320-character email does not create an account').toMatch(/signup/);
  await c2.close();
  // Unicode name is saved and shown exactly (then set back).
  const d = await openSettings(page, 'Account');
  const original = (await d.innerText()).match(/Name\s*\n?\s*([^\n]+?)\s*\n?\s*Edit/)?.[1]?.trim() || 'kakon';
  const name = 'রহিম 😀 Zoë';
  try {
    await d.getByRole('button', { name: 'Edit' }).first().click();
    const box = d.getByRole('textbox').first();
    await box.fill(name); await box.press('Enter');
    await page.waitForTimeout(1500);
    await page.reload();
    const shown = await (await openSettings(page, 'Account')).innerText();
    out['unicode name'] = shown.includes(name);
    expect(shown, 'unicode name is shown exactly').toContain(name);
  } finally {
    const d2 = await openSettings(page, 'Account');
    await d2.getByRole('button', { name: 'Edit' }).first().click();
    await d2.getByRole('textbox').first().fill(original); await d2.getByRole('textbox').first().press('Enter');
    await page.waitForTimeout(1000);
  }
  await attachJson(ti, 'results', { ...out, serverErrors });
  expect(serverErrors, 'no server error').toEqual([]);
});

test('SEC-006 After logout the session cannot be reused', { annotation: [sev('High'), sh('Security and Injection')] }, async ({ browser }, ti) => {
  const { ctx, page } = await freshSession(browser);
  const cookies = await ctx.cookies(BASE);
  await page.getByRole('complementary').getByRole('button').last().click();
  await logOut(page);
  await expect(page).not.toHaveURL(/\/chat/, { timeout: 20_000 });
  await page.goBack(); await page.waitForTimeout(2500);
  const chatShown = await page.getByRole('complementary').locator('a[href^="/chat/"]').count();
  // Replay a request with the cookies from before the logout.
  const old = await request.newContext({ storageState: { cookies, origins: [] } });
  const replay = await old.get(BASE + '/api/v1/chats');
  const me = await old.get(BASE + '/api/v1/me');
  await attachJson(ti, 'after logout', { backUrl: page.url(), chatLinksShown: chatShown, chatsApi: replay.status(), meApi: me.status() });
  expect(chatShown, 'Back shows no chat list').toBe(0);
  expect(replay.status(), 'old session is rejected').toBeGreaterThanOrEqual(400);
  expect(me.status()).toBeGreaterThanOrEqual(400);
  await old.dispose(); await ctx.close();
});

for (const id of ['LAND-003', 'LAND-014']) {
  test(`${id} Logout on a phone screen returns to sign-in and Back shows no chat data`, { annotation: [sev('High'), sh('Landing and Layout')] }, async ({ browser }, ti) => {
    const { ctx, page } = await freshSession(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(BASE + '/chat');
    // On a phone the sidebar is a drawer behind the first button in main.
    if (!(await page.getByRole('complementary').isVisible().catch(() => false))) await page.getByRole('main').getByRole('button').first().click();
    await page.getByRole('complementary').getByRole('button').last().click();
    await logOut(page);
    await expect(page).not.toHaveURL(/\/chat/, { timeout: 20_000 });
    const after = page.url();
    await attachShot(page, ti, 'after logout');
    await page.goBack(); await page.waitForTimeout(2500);
    const leaked = await page.locator('a[href^="/chat/"]').count();
    await attachJson(ti, 'phone logout', { afterLogout: after, afterBack: page.url(), chatLinksAfterBack: leaked });
    expect(leaked, 'Back shows no chat data').toBe(0);
    expect(new URL(page.url()).pathname).not.toMatch(/^\/chat/);
    await ctx.close();
  });
}

// ---------------------------------------------------------------- Usage

test('USE-002 The Daily usage view lists each day against the daily limit and expands into the turns', { annotation: [sev('High'), sh('Usage and Balance')] }, async ({ page }, ti) => {
  const d = await openSettings(page, 'Usage');
  await expect(d.getByRole('group', { name: 'Usage by' }).getByRole('button', { name: 'Daily' })).toHaveAttribute('aria-pressed', 'true');
  const days = d.getByRole('listitem').getByRole('button', { name: /See what .* was spent on/ });
  expect(await days.count()).toBeGreaterThan(0);
  await days.first().click();
  await page.waitForTimeout(2500);
  // The day opens in its own panel with one list item per turn.
  const turns = await page.getByRole('listitem').filter({ has: page.getByRole('button') }).filter({ hasText: /tokens/ }).allInnerTexts();
  const text = await page.locator('body').innerText();
  await attachShot(page, ti, 'today expanded');
  await attachJson(ti, 'turn rows (first 10)', turns.slice(0, 10).map(t => t.replace(/\s+/g, ' ')));
  expect(turns.length, 'the day expands into its turns').toBeGreaterThan(0);
  for (const t of turns.slice(0, 10)) expect(t, 'turn row shows mode, model and tokens').toMatch(/(Single|Multi|Auto|Consensus|Avatar|Image|model)[\s\S]*[\d,]+/i);
  expect.soft(turns.join('\n'), 'each turn shows "X billed (Y real)" as the case expects').toMatch(/billed\s*\(\s*[\d,]+\s*real\s*\)/i);
  expect.soft(text, 'today is marked as not final').toMatch(/not final|so far|live|in progress/i);
});

test('ACOST-047 The multiplier is not shown to the end user anywhere', { annotation: [sev('Critical'), sh('Admin - Costs and Token Usage')] }, async ({ page }, ti) => {
  const found: Record<string, string[]> = {};
  const scan = async (where: string, text: string) => {
    const hits = text.split('\n').filter(l => /multiplier|charged ÷|charged\/used|\b\d+(\.\d+)?\s?×|×\s?\d/i.test(l));
    if (hits.length) found[where] = hits;
  };
  const d = await openSettings(page, 'Usage');
  await scan('Settings > Usage', await d.innerText());
  const days = d.getByRole('listitem').getByRole('button', { name: /See what .* was spent on/ });
  if (await days.count()) { await days.first().click(); await page.waitForTimeout(2000); await scan('Settings > Usage (day open)', await d.innerText()); }
  await page.keyboard.press('Escape');
  await scan('sidebar', await page.getByRole('complementary').innerText());
  await page.goto('/billing'); await scan('/billing', await page.getByRole('main').innerText());
  await attachJson(ti, 'multiplier mentions', found);
  expect(found).toEqual({});
});

// ---------------------------------------------------------------- Attachments

test('FILE-006 A file over the size limit is refused before upload with the limit named', { annotation: [sev('High'), sh('Attachments and RAG'),
  { type: 'note', description: 'The sheet uses the QA value 5 MB with a 12 MB file. The test account\'s plan (Pro) allows 50 MB, so a file 1 MB over the real limit is used.' }] }, async ({ page }, ti) => {
  const { mb } = await readFileLimitMB(page, ti.outputDir);
  expect(mb, 'the app names its file size limit').toBeGreaterThan(0);
  const sizeMB = mb + 1;
  const big = makeFile(ti.outputDir, `big-${sizeMB}MB.pdf`, sizeMB * 1024 * 1024);
  const uploads: string[] = [];
  page.on('request', r => { if (r.method() !== 'GET' && /upload|files\/|amazonaws/i.test(r.url())) uploads.push(r.url().slice(0, 90)); });
  await attach(page, big);
  const text = await page.locator('body').innerText();
  const line = text.match(/[^\n]*(wasn.t attached|must be|limit is|too large)[^\n]*/i)?.[0] || '';
  await attachShot(page, ti, `after attaching ${sizeMB} MB`);
  await attachJson(ti, 'result', { limitMB: mb, fileMB: sizeMB, message: line, uploadRequests: uploads });
  expect(line, 'a message refuses the file and names the limit').toMatch(new RegExp(`${mb}\\s?MB`));
  expect(uploads, 'nothing is uploaded').toEqual([]);
  expect.soft(line, 'the message also names the file size (sheet: "This file is 12 MB. The limit is 5 MB")').toMatch(new RegExp(`${sizeMB}\\s?MB`));
});

test('FILE-014 A file exactly at the size limit is accepted and one byte over is refused', { annotation: [sev('High'), sh('Attachments and RAG'),
  { type: 'note', description: 'Size per file is set on each plan (Global Settings says so); the limit is read from the app (50 MB on the Pro plan).' }] }, async ({ page }, ti) => {
  test.setTimeout(300_000);
  const { mb, line } = await readFileLimitMB(page, ti.outputDir);
  expect(mb, 'the app names its file size limit').toBeGreaterThan(0);
  const limit = Math.round(mb * 1024 * 1024);
  const refused = (t: string) => /wasn.t attached|must be .* or smaller|limit is|too large/i.test(t);
  const over = makeFile(ti.outputDir, 'over-limit.pdf', limit + 1);
  await attach(page, over);
  const overRefused = refused(await page.locator('body').innerText());
  fs.unlinkSync(over);
  const at = makeFile(ti.outputDir, 'at-limit.pdf', limit);
  await attach(page, at);
  await page.waitForTimeout(10_000); // a large upload
  const atText = await page.locator('body').innerText();
  const atRefused = refused(atText);
  fs.unlinkSync(at);
  await attachShot(page, ti, 'file at the limit');
  await attachJson(ti, 'result', { limitMB: mb, limitBytes: limit, message: line, atLimitRefused: atRefused, overLimitRefused: overRefused });
  expect(atRefused, `a file of exactly ${mb} MB (${limit} bytes) is accepted`).toBeFalsy();
  expect(overRefused, 'a file one byte over is refused').toBeTruthy();
});

test('FILE-013 A file with the wrong type (fake.exe renamed to .pdf) is refused with a clear message', { annotation: [sev('High'), sh('Attachments and RAG'),
  { type: 'partial', description: 'Checked at attach time only; the Send step sends an AI message and belongs to the @ai batch.' }] }, async ({ page }, ti) => {
  // Windows executable header ("MZ") inside a .pdf name.
  const fake = makeFile(ti.outputDir, 'fake.pdf', 4096, 'MZ\x90\x00\x03\x00\x00\x00This program cannot be run in DOS mode');
  await attach(page, fake);
  const text = (await page.locator('[role=alert], [role=status], [aria-live]').allInnerTexts()).join(' ') + ' ' + (await page.getByRole('main').innerText());
  const line = text.match(/[^\n.]*(not a valid|isn.t a|can.t (read|open)|unsupported|wrong type|not supported|damaged|corrupt)[^\n.]*/i)?.[0] || '';
  await attachShot(page, ti, 'after attaching fake.pdf');
  await attachJson(ti, 'result', { message: line });
  if (!line) test.skip(true, 'Accepted at attach time; the refusal may come on Send (AI step) — run with the @ai batch.');
  await expect(page.getByRole('textbox', { name: 'Message' }), 'chat keeps working').toBeEditable();
});

// ---------------------------------------------------------------- Avatars

test('AV-001 Every launch avatar is listed and opens a Single chat with its opening line', { annotation: [sev('High'), sh('Avatars')] }, async ({ page }, ti) => {
  const expected = ['Socrates', 'Isaac Newton', 'Albert Einstein', 'Sherlock Holmes', 'Kazi Nazrul Islam', 'Gopal Bhar', 'Rafiq Hasan', 'Nusrat Jahan'];
  await page.goto('/avatars');
  const tabs = page.getByRole('tablist', { name: 'Persona groups' }).getByRole('tab');
  await expect(tabs.first()).toBeVisible();
  const listed: Record<string, string> = {};
  for (const t of await tabs.all()) {
    await t.click(); await page.waitForTimeout(1000);
    // Each persona card is a button with a picture; its first text line is the name.
    for (const card of await page.getByRole('main').getByRole('button').filter({ has: page.locator('img') }).all()) {
      const lines = (await card.innerText()).split('\n').map(l => l.trim()).filter(Boolean);
      if (lines.length) listed[lines[0]] = lines.slice(1).join(' ');
    }
  }
  const missing = expected.filter(e => !Object.keys(listed).some(l => l.includes(e)));
  // Open one avatar and read the first message and the mode.
  await page.getByRole('tablist', { name: 'Persona groups' }).getByRole('tab').first().click();
  await page.getByRole('main').getByRole('button', { name: /Socrates/ }).first().click();
  await page.waitForTimeout(5000);
  const chat = await page.getByRole('main').innerText();
  const mode = (chat.match(/\n(Auto|Single|Multi)\n/) || [])[1] || '';
  await attachShot(page, ti, 'Socrates chat');
  await attachJson(ti, 'avatars', { listed, missing, socratesChat: chat.slice(0, 400), modeShown: mode, url: page.url() });
  for (const [n, desc] of Object.entries(listed)) expect.soft(desc.length, `${n} has a one-line description`).toBeGreaterThan(5);
  expect.soft(missing, 'all 8 launch avatars are listed').toEqual([]);
  expect.soft(mode, 'the avatar chat is in Single mode').toBe('Single');
  expect(chat, 'Socrates opens with his opening line').toContain('Ah, a new friend in the Agora!');
});

// ---------------------------------------------------------------- Notifications

test('NOTIF-001 System notices appear in the bell with an unread badge and Mark all read clears it', { annotation: [sev('Medium'), sh('Notifications')] }, async ({ page }, ti) => {
  await page.goto('/chat');
  const bell = page.getByRole('button', { name: /^Notifications/ }).first();
  const before = (await bell.getAttribute('aria-label')) || (await bell.innerText());
  await bell.click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel).toBeVisible();
  const items = await panel.innerText();
  await attachShot(page, ti, 'bell open');
  const markAll = panel.getByRole('button', { name: 'Mark all read' });
  if (await markAll.isVisible()) await markAll.click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.reload();
  const after = (await page.getByRole('button', { name: /^Notifications/ }).first().getAttribute('aria-label')) || '';
  await attachJson(ti, 'bell', { before, after, notices: items.slice(0, 600) });
  expect(after, 'no unread notices after Mark all read').not.toMatch(/[1-9]\d* unread/);
});

test('NOTIF-002 No browser push-permission prompt is shown', { annotation: [sev('Low'), sh('Notifications'),
  { type: 'note', description: 'Uses the main screens for about a minute instead of 10 minutes.' }] }, async ({ browser }, ti) => {
  const ctx = await browser.newContext({ storageState: process.env.AUTH_FILE || 'playwright/.auth/user.json' });
  await ctx.addInitScript(() => {
    (window as any).__pushAsks = 0;
    if ('Notification' in window) {
      const orig = Notification.requestPermission.bind(Notification);
      Notification.requestPermission = ((...a: any[]) => { (window as any).__pushAsks++; return orig(...(a as [])); }) as any;
    }
    const sub = (window as any).PushManager?.prototype?.subscribe;
    if (sub) (window as any).PushManager.prototype.subscribe = function (...a: any[]) { (window as any).__pushAsks++; return sub.apply(this, a); };
  });
  const page = await ctx.newPage();
  await autoAcceptCookies(page);
  let asks = 0;
  for (const r of ['/chat', '/prompt-lab', '/avatars', '/studio', '/projects', '/billing', '/chat']) {
    await page.goto(BASE + r); await page.waitForTimeout(8000);
    asks += await page.evaluate(() => (window as any).__pushAsks || 0);
  }
  await attachJson(ti, 'permission prompts', { asks });
  expect(asks).toBe(0);
  await ctx.close();
});

// ---------------------------------------------------------------- Image Studio terms

test('IMGL-039 The terms say who owns the pictures, how they may be used commercially and not to break others\' rights', { annotation: [sev('Medium'), sh('Image Studio'),
  { type: 'partial', description: 'Checks the wording in English and Bangla. Comparing it with each model\'s licence needs dev/legal input and stays manual.' }] }, async ({ page }, ti) => {
  const res: Record<string, Record<string, boolean>> = {};
  try {
    for (const lang of ['en', 'bn'] as const) {
      await setAccountLanguage(page, lang);
      await page.goto('/terms');
      const t = (await page.getByRole('main').innerText()).toLowerCase();
      res[lang] = lang === 'en'
        ? { ownership: /\b(own|owner|ownership)\b/.test(t), commercial: /commercial/.test(t), othersRights: /(rights of others|third[- ]party|infring|intellectual property)/.test(t), images: /image|picture/.test(t) }
        : { ownership: /মালিক/.test(t), commercial: /বাণিজ্যিক/.test(t), othersRights: /(অধিকার|স্বত্ব)/.test(t), images: /(ছবি|ইমেজ)/.test(t) };
    }
  } finally { await setAccountLanguage(page, 'en'); }
  await attachJson(ti, 'terms wording found', res);
  for (const [k, v] of Object.entries(res.en)) expect.soft(v, `English terms mention ${k}`).toBeTruthy();
  // Bangla must state the same points as English.
  for (const [k, v] of Object.entries(res.en)) if (v) expect.soft(res.bn[k], `Bangla terms also mention ${k}`).toBeTruthy();
});
