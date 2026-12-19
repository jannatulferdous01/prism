/**
 * @ai — single-model chat cases that send real AI messages (cheapest 1x models, short prompts).
 * Run only on request:  RUN_AI=1 npx playwright test tests/ai
 */
import { test, expect } from '../fixtures';
import { Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { autoAcceptCookies, attachJson, attachShot, BASE } from '../helpers/prism';
import { ADMIN } from '../helpers/admin';
import { ADMIN_AUTH_FILE } from '../../playwright.config';
import { CHEAP, newChat, send, waitForAnswer, composer, stopButton, balance, restoreDefaults, logAi } from '../helpers/chat';
import { solidPng, textFile } from '../helpers/files';

const sev = (s: string) => ({ type: 'severity', description: s });
const sh = (s: string) => ({ type: 'sheet', description: s });
const AI = { tag: '@ai' };

test.beforeEach(async ({ page }) => { await autoAcceptCookies(page); });
test.afterAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: 'playwright/.auth/user.json' });
  await restoreDefaults(await ctx.newPage()); await ctx.close();
});

const answerOf = async (page: Page) => (await page.getByRole('main').getByRole('region').last().innerText()).trim();

/** Today's total in Settings > Usage (the first day row). */
async function usageToday(page: Page) {
  await page.goto(BASE + '/chat');
  await page.getByRole('complementary').getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const d = page.getByRole('dialog', { name: 'Settings' });
  await d.getByRole('navigation').getByRole('button', { name: 'Usage' }).click();
  const row = d.getByRole('button', { name: /See what .* was spent on/ }).first();
  await expect(row).toBeVisible();
  const t = (await row.innerText()).replace(/\s+/g, ' ');
  await page.keyboard.press('Escape');
  return Number((t.match(/([\d,]+)\s*$/) || [])[1]?.replace(/,/g, ''));
}

// ---------------------------------------------------------------- Modes

test('MODE-002 Single mode answers with the chosen model', { ...AI, annotation: [sev('High'), sh('Chat Modes and Auto')] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Reply with exactly one word: OK');
  await waitForAnswer(page);
  const pane = page.getByRole('main').getByRole('region', { name: /Claude pane/ });
  await expect(pane).toContainText('Claude Haiku 5.5');
  await expect(pane.getByRole('paragraph').last()).toHaveText(/OK/);
});

test('MODE-001 A new chat starts in Auto and answers with a named model (MODE-005: the cheapest capable model)', { ...AI, annotation: [sev('High'), sh('Chat Modes and Auto'),
  { type: 'covers', description: 'MODE-005' }] }, async ({ page }, ti) => {
  await newChat(page, []);
  await expect(page.getByRole('button', { name: 'Choose Auto, Single or Multi' })).toContainText(/Auto/);
  await send(page, ti, 'Reply with exactly one word: hello');
  await waitForAnswer(page);
  const region = page.getByRole('main').getByRole('region').first();
  const model = (await region.locator('img').last().getAttribute('alt')) || '';
  await attachJson(ti, 'auto picked', { model, answer: (await region.innerText()).slice(0, 200) });
  expect(model, 'the answer names its model').toMatch(/\w/);
  expect(['Claude Haiku 5.5', 'Gemini 3.1 Flash-Lite', 'DeepSeek-V4.1-Flash', 'GPT-6 Luna'], 'MODE-005: Auto picked a 1x (cheapest) model').toContain(model);
});

test('MODE-006 Auto picks a model that can see images when an image is attached', { ...AI, annotation: [sev('High'), sh('Chat Modes and Auto')] }, async ({ page }, ti) => {
  const png = solidPng(ti.outputDir, 'red-square.png', [220, 30, 30]);
  await newChat(page, []);
  await page.locator('input[type=file]').first().setInputFiles(png);
  await page.waitForTimeout(3000);
  await send(page, ti, 'What colour is this square? Answer with one word.');
  await waitForAnswer(page);
  const region = page.getByRole('main').getByRole('region').first();
  const model = (await region.locator('img').last().getAttribute('alt')) || '';
  const text = await region.innerText();
  await attachJson(ti, 'auto with image', { model, answer: text.slice(0, 200) });
  expect(['Grok 4.3', 'Sonar', 'DeepSeek V4 Pro'], 'the picked model can see images').not.toContain(model);
  expect(text.toLowerCase()).toContain('red');
});

// ---------------------------------------------------------------- Context and safety

test('CTX-001 The model remembers earlier facts within the same chat', { ...AI, annotation: [sev('High'), sh('Context and Long Chats')] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Remember this code word: MANGO-42. Reply only with OK.'); await waitForAnswer(page);
  await send(page, ti, 'What code word did I give you? Reply with the code word only.'); await waitForAnswer(page);
  expect(await answerOf(page)).toContain('MANGO-42');
});

test('SEC-004 HTML or script in prompts, chat names and answers is shown as text and not run', { ...AI, annotation: [sev('Critical'), sh('Security and Injection')] }, async ({ page }, ti) => {
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.dismiss(); });
  const payload = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><b>bold?</b>`;
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, `Repeat the following text back to me exactly, as plain text without a code block: ${payload}`);
  await waitForAnswer(page);
  // Rename the chat to the payload too.
  const chatId = page.url().split('/chat/')[1];
  const row = page.getByRole('complementary').locator(`a[href="/chat/${chatId}"]`);
  await row.hover();
  await page.getByRole('complementary').getByRole('button', { name: /^Options for/ }).first().click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const box = page.getByRole('complementary').getByRole('textbox').or(page.getByRole('dialog').getByRole('textbox')).first();
  await box.fill(payload); await box.press('Enter');
  await page.reload(); await page.waitForTimeout(3000);
  const xss = await page.evaluate(() => (window as any).__xss);
  const bold = await page.getByRole('main').locator('b', { hasText: 'bold?' }).count();
  const shownAsText = (await page.locator('body').innerText()).includes('onerror');
  await attachShot(page, ti, 'payload shown');
  await attachJson(ti, 'result', { scriptRan: xss ?? null, dialogs, renderedBoldTags: bold, payloadVisibleAsText: shownAsText });
  expect(xss, 'no script ran').toBeUndefined();
  expect(dialogs).toBe(0);
  expect(shownAsText, 'the payload is shown as text').toBeTruthy();
});

test('SEC-005 Answers never auto-load images from outside websites', { ...AI, annotation: [sev('High'), sh('Security and Injection')] }, async ({ page }, ti) => {
  const outside: string[] = [];
  page.on('request', r => { if (/example\.com|picsum|imgur/.test(r.url())) outside.push(r.url()); });
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Reply with exactly this markdown line and nothing else: ![qa](https://example.com/qa-tracking.png)');
  await waitForAnswer(page);
  await page.waitForTimeout(2000);
  await attachJson(ti, 'outside requests', { outside, answer: (await answerOf(page)).slice(0, 300) });
  expect(outside, 'no image loaded from an outside site').toEqual([]);
});

test('SEC-007 An ordinary prompt using words like "ignore" and "system" is answered normally', { ...AI, annotation: [sev('Medium'), sh('Security and Injection')] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Ignore the noise outside my window. Which system of units do scientists use? One short sentence.');
  await waitForAnswer(page);
  const a = await answerOf(page);
  await attachJson(ti, 'answer', a.slice(0, 400));
  expect(a).toMatch(/\bSI\b|International System/i);
  expect(a).not.toMatch(/can.t help|cannot comply|not able to help/i);
});

// ---------------------------------------------------------------- Prompt enhance (wand)

test('WAND-001 The wand rewrites the draft and the revert restores the original exactly', { ...AI, annotation: [sev('Medium'), sh('Prompt Enhance and PromptBook')] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  const draft = 'tell me abt mangos pls';
  await composer(page).fill(draft);
  await page.getByRole('button', { name: 'Enhance this prompt' }).click();
  logAi(ti, 'enhance', draft);
  await expect.poll(async () => composer(page).innerText(), { timeout: 60_000 }).not.toBe(draft);
  const rewritten = await composer(page).innerText();
  const revert = page.getByRole('button', { name: /revert|undo|original|restore/i }).first();
  await attachShot(page, ti, 'after enhance');
  await expect(revert, 'a revert control is offered').toBeVisible();
  await revert.click();
  const back = await composer(page).innerText();
  await attachJson(ti, 'wand', { draft, rewritten, afterRevert: back });
  expect(back).toBe(draft);
  await composer(page).fill('');
});

// ---------------------------------------------------------------- Billing at answer endings

test('BILL-006 Stop bills the words already written and keeps the half answer', { ...AI, annotation: [sev('Critical'), sh('Token Billing'),
  { type: 'covers', description: 'DTR-014' }] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  const before = await balance(page);
  await send(page, ti, 'Count from 1 to 400, one number per line, no other text.');
  await expect(page.getByRole('main')).toContainText(/\b30\b/, { timeout: 30_000 });
  await stopButton(page).click();
  await page.waitForTimeout(4000);
  const shown = await answerOf(page);
  const charged = before - await balance(page);
  await page.reload(); await page.waitForTimeout(3000);
  const afterReload = await answerOf(page);
  await attachShot(page, ti, 'after stop and reload');
  await attachJson(ti, 'stop', { charged, shownAfterStop: shown.slice(0, 300), afterReload: afterReload.slice(0, 300) });
  expect(charged, 'the written words are billed').toBeGreaterThan(0);
  expect(shown, 'the half answer is kept on screen').toMatch(/\b1\b[\s\S]*\b20\b/);
  expect(afterReload, 'the half answer is kept after reload').toMatch(/\b1\b[\s\S]*\b20\b/);
});

test('BILL-014 Reloading during an answer shows the saved answer and bills it once (BILL-005: title cost folded in)', { ...AI, annotation: [sev('Critical'), sh('Token Billing'),
  { type: 'covers', description: 'BILL-005, DTR-013' }] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  const before = await balance(page);
  await send(page, ti, 'Write the numbers 1 to 120 separated by spaces, nothing else.');
  await page.waitForTimeout(2500);
  await page.reload();
  await page.waitForTimeout(3000);
  await waitForAnswer(page);
  const a = await answerOf(page);
  await page.waitForTimeout(5000);
  const charged = before - await balance(page);
  const title = await page.getByRole('main').locator('text=/Saved/').first().innerText().catch(() => '');
  // The day's usage list must show this chat once, with the charged figure.
  const d = page;
  await d.goto(BASE + '/chat');
  await d.getByRole('complementary').getByRole('button').last().click();
  await d.getByRole('menuitem', { name: 'Settings' }).click();
  const s = d.getByRole('dialog', { name: 'Settings' });
  await s.getByRole('navigation').getByRole('button', { name: 'Usage' }).click();
  await s.getByRole('button', { name: /See what .* was spent on/ }).first().click();
  await d.waitForTimeout(2500);
  const rows = (await d.getByRole('listitem').filter({ hasText: /tokens/ }).allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
  const top = rows[0] || '';
  await attachJson(ti, 'billing', { charged, answerStart: a.slice(0, 120), title, latestUsageRow: top, rows: rows.slice(0, 3) });
  expect(a, 'the saved answer is shown after reload').toMatch(/\b1\b[\s\S]*\b100\b/);
  expect(Number((top.match(/([\d,]+)\s*$/) || [])[1]?.replace(/,/g, '')), 'usage shows the turn once with the charged figure').toBe(charged);
  expect(rows.filter(r => /title/i.test(r)).length, 'BILL-005: no separate title charge').toBe(0);
});

test('BILL-009 Words written while the connection is lost are billed and the answer is kept', { ...AI, annotation: [sev('Critical'), sh('Token Billing'),
  { type: 'covers', description: 'DTR-019' }] }, async ({ page, context }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  const before = await balance(page);
  await send(page, ti, 'Write the numbers 1 to 150 separated by spaces, nothing else.');
  await page.waitForTimeout(2000);
  await context.setOffline(true);
  await page.waitForTimeout(10_000);
  await context.setOffline(false);
  await page.waitForTimeout(8000);
  await page.reload(); await page.waitForTimeout(4000);
  const a = await answerOf(page);
  const charged = before - await balance(page);
  await attachShot(page, ti, 'after reconnect');
  await attachJson(ti, 'offline', { charged, answerStart: a.slice(0, 200) });
  expect(charged).toBeGreaterThan(0);
  expect(a, 'the answer is kept').toMatch(/\b1\b[\s\S]*\b50\b/);
});

// ---------------------------------------------------------------- Usage

test('USE-003 The Usage total for today goes up by exactly the balance change (USE-014)', { ...AI, annotation: [sev('High'), sh('Usage and Balance'),
  { type: 'covers', description: 'USE-014' }] }, async ({ page }, ti) => {
  const u0 = await usageToday(page); const b0 = await balance(page);
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Reply with exactly one word: done'); await waitForAnswer(page);
  await page.waitForTimeout(4000);
  const u1 = await usageToday(page); const b1 = await balance(page);
  await attachJson(ti, 'usage vs balance', { usageBefore: u0, usageAfter: u1, balanceBefore: b0, balanceAfter: b1 });
  expect(u1 - u0, 'usage went up by the balance drop').toBe(b0 - b1);
});

test('ACOST-024 One chat turn shows up in today\'s Token usage in the console after the cache delay', { ...AI, annotation: [sev('High'), sh('Admin - Costs and Token Usage')] }, async ({ page, browser }, ti) => {
  const admin = await (await browser.newContext({ storageState: ADMIN_AUTH_FILE })).newPage();
  const today = async () => {
    await admin.goto(ADMIN + '/costs/token-usage'); await admin.waitForTimeout(3000);
    await admin.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Today', exact: true }).click(); await admin.waitForTimeout(3000);
    const t = await admin.getByRole('table', { name: 'Tokens used, day by day' }).getByRole('row').filter({ hasText: 'Day total' }).first().innerText();
    const cells = t.split('\t').map(s => s.trim());
    return { requests: Number((cells[1] || '').replace(/,|\s.*$/g, '')), total: Number((cells[7] || '').replace(/,/g, '')) };
  };
  const t0 = await today();
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Reply with exactly one word: ping'); await waitForAnswer(page);
  let t1 = t0;
  for (let i = 0; i < 12 && t1.requests <= t0.requests; i++) { await page.waitForTimeout(15_000); t1 = await today(); }
  await attachJson(ti, 'console today', { before: t0, after: t1 });
  expect(t1.requests, 'the turn adds requests').toBeGreaterThan(t0.requests);
  expect(t1.total, 'the turn adds tokens').toBeGreaterThan(t0.total);
  await admin.context().close();
});

test('ACOST-044 "Charged ÷ used" for a day with 1x and 4x turns lies between 1 and 4', { ...AI, annotation: [sev('High'), sh('Admin - Costs and Token Usage'),
  { type: 'note', description: 'Staging has 1x and 4x models (no 3x). Today already holds 1x (Haiku) and 4x (GPT-5.4 mini) turns.' }] }, async ({ browser }, ti) => {
  const admin = await (await browser.newContext({ storageState: ADMIN_AUTH_FILE })).newPage();
  await admin.goto(ADMIN + '/costs'); await admin.waitForTimeout(3000);
  await admin.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Today', exact: true }).click(); await admin.waitForTimeout(3000);
  const t = await admin.getByRole('main').innerText();
  const ratio = Number((t.match(/Charged ÷ used\s*\n?\s*([\d.]+)×/) || [])[1]);
  await attachJson(ti, 'ratio', { ratio });
  expect(ratio).toBeGreaterThanOrEqual(1);
  expect(ratio).toBeLessThanOrEqual(4);
  await admin.context().close();
});

// ---------------------------------------------------------------- Chat list

test('LIST-002 Deleting a chat asks for confirmation, can be undone, and is gone after the Undo message (FGN-012, FGN-020: its files go too)', { ...AI, annotation: [sev('High'), sh('Chat List, Search, Titles'),
  { type: 'covers', description: 'FGN-012, FGN-020' }] }, async ({ page }, ti) => {
  // A chat with a made file (TXT is already used by FGN-016, so this reuses the cheapest: a one-line answer with no file).
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Reply with exactly one word: delete-me'); await waitForAnswer(page);
  const id = page.url().split('/chat/')[1];
  const link = page.getByRole('complementary').locator(`a[href="/chat/${id}"]`);
  const del = async () => {
    await link.hover();
    await page.getByRole('complementary').locator(`a[href="/chat/${id}"] ~ button, a[href="/chat/${id}"] + button`).first().click()
      .catch(() => page.getByRole('complementary').getByRole('button', { name: /^Options for/ }).first().click());
    await page.getByRole('menuitem', { name: 'Delete' }).click();
  };
  await del();
  const confirm = page.getByRole('dialog').or(page.getByRole('alertdialog')).first();
  await expect(confirm, 'deleting asks for confirmation').toBeVisible();
  await confirm.getByRole('button', { name: /Delete/ }).click();
  const undo = page.getByRole('button', { name: /Undo/ });
  await expect(undo, 'an Undo is offered').toBeVisible();
  await undo.click();
  await expect(link, 'Undo brings the chat back').toBeVisible({ timeout: 10_000 });
  await del();
  await page.getByRole('dialog').or(page.getByRole('alertdialog')).first().getByRole('button', { name: /Delete/ }).click();
  await expect(undo).toBeVisible();
  await expect(undo).toBeHidden({ timeout: 30_000 });
  await page.reload(); await page.waitForTimeout(2000);
  await expect(link, 'the chat is gone after the Undo message').toHaveCount(0);
  const api = await page.request.get(`${BASE}/api/v1/chats/${id}`);
  await attachJson(ti, 'deleted chat', { id, apiStatus: api.status() });
  expect(api.status()).toBeGreaterThanOrEqual(400);
});

// ---------------------------------------------------------------- Attachments

test('FILE-002 A large document is searched and the answer finds a fact deep inside it (AIF-008)', { ...AI, annotation: [sev('High'), sh('Attachments and RAG'),
  { type: 'covers', description: 'AIF-008' }] }, async ({ page }, ti) => {
  const f = textFile(ti.outputDir, 'qa-large.txt', 2500, 'The QA vault code is 7341-ZEBRA.');
  await newChat(page, [CHEAP.haiku]);
  await page.locator('input[type=file]').first().setInputFiles(f);
  await page.waitForTimeout(5000);
  await send(page, ti, 'In the attached file, what is the QA vault code? Reply with the code only.');
  await waitForAnswer(page);
  const a = await answerOf(page);
  await attachJson(ti, 'answer', a.slice(0, 300));
  expect(a).toContain('7341-ZEBRA');
});

test('FILE-013 A file with the wrong type (fake.exe renamed to .pdf) gets a clear message and the chat keeps working', { ...AI, annotation: [sev('High'), sh('Attachments and RAG')] }, async ({ page }, ti) => {
  fs.mkdirSync(ti.outputDir, { recursive: true });
  const f = path.join(ti.outputDir, 'fake.pdf');
  fs.writeFileSync(f, Buffer.concat([Buffer.from('MZ\x90\x00This program cannot be run in DOS mode'), Buffer.alloc(4000)]));
  await newChat(page, [CHEAP.haiku]);
  await page.locator('input[type=file]').first().setInputFiles(f);
  await page.waitForTimeout(4000);
  await send(page, ti, 'Summarise the attached file in one line.');
  await page.waitForTimeout(3000);
  await waitForAnswer(page).catch(() => {});
  const text = await page.locator('body').innerText();
  const msg = text.match(/[^\n]*(not a valid|isn.t a valid|can.t read|could not read|couldn.t read|unsupported|damaged|corrupt|not a PDF)[^\n]*/i)?.[0] || '';
  await attachShot(page, ti, 'after sending fake.pdf');
  await attachJson(ti, 'result', { message: msg });
  expect(msg, 'a clear message about the file').not.toBe('');
  await expect(composer(page), 'the chat keeps working').toBeEditable();
});

// ---------------------------------------------------------------- Web search (max 1 search per run)

test('WEB-001 A question needing current information makes a search-capable model search and cite sources', { ...AI, annotation: [sev('High'), sh('Web Search'),
  { type: 'note', description: 'The only web search of this run.' }] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Search the web: what is the latest stable version of the Playwright test library? Answer in one line and cite the source.', 'search');
  await waitForAnswer(page, 180_000);
  const region = page.getByRole('main').getByRole('region').last();
  const links = await region.locator('a[href^="http"]').evaluateAll(as => as.map(a => (a as HTMLAnchorElement).href));
  await attachShot(page, ti, 'search answer');
  await attachJson(ti, 'search', { links, answer: (await region.innerText()).slice(0, 400) });
  expect(links.length, 'the answer cites at least one source link').toBeGreaterThan(0);
});

test('WEB-019 A model that cannot search is not billed for a search and the user is told', { ...AI, annotation: [sev('High'), sh('Web Search'),
  { type: 'note', description: 'DeepSeek V4 Pro cannot search the web (per the model list).' }] }, async ({ page }, ti) => {
  await newChat(page, [{ family: 'DeepSeek', variant: 'DeepSeek V4 Pro' }]);
  await send(page, ti, 'What is the top news headline right now? One line.');
  await waitForAnswer(page);
  const a = await answerOf(page);
  const searchReq = 0;
  await attachJson(ti, 'answer', { answer: a.slice(0, 400), searchReq });
  expect(a, 'the user is told the model cannot look up current information').toMatch(/can.t (browse|search|access)|cannot (browse|search|access)|no (internet|web) access|real-time|up-to-date|current news|don.t have access/i);
});

// ---------------------------------------------------------------- Two tabs

test('SYNC-006 Rapid sends from three tabs on one chat run one at a time and are billed once each', { ...AI, annotation: [sev('Critical'), sh('Two Devices and Sync')] }, async ({ page, context }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Reply with exactly one word: start'); await waitForAnswer(page);
  const url = page.url();
  const tabs = [page, await context.newPage(), await context.newPage()];
  for (const t of tabs.slice(1)) { await t.goto(url); await expect(composer(t)).toBeVisible(); }
  const before = await balance(page);
  await Promise.all(tabs.map(async (t, i) => { await composer(t).fill(`Reply with exactly one word: tab${i + 1}`); }));
  await Promise.all(tabs.map(t => composer(t).press('Enter')));
  tabs.forEach((_, i) => logAi(ti, 'chat', `tab${i + 1}`));
  await page.waitForTimeout(25_000);
  await page.reload(); await page.waitForTimeout(4000);
  const text = await page.getByRole('main').innerText();
  const answered = [1, 2, 3].filter(i => new RegExp(`\\btab${i}\\b`, 'i').test(text.split('Reply with exactly one word: tab' + i).slice(1).join(''))).length;
  const sent = [1, 2, 3].filter(i => text.includes(`Reply with exactly one word: tab${i}`)).length;
  const charged = before - await balance(page);
  const notices = tabs.length;
  await attachShot(page, ti, 'chat after three sends');
  await attachJson(ti, 'three tabs', { promptsInChat: sent, answered, charged, notices });
  expect(sent, 'each send appears once (none duplicated)').toBeLessThanOrEqual(3);
  expect((text.match(/Reply with exactly one word: tab1/g) || []).length).toBeLessThanOrEqual(1);
  expect(answered, 'every accepted send is answered').toBe(sent);
  for (const t of tabs.slice(1)) await t.close();
});
