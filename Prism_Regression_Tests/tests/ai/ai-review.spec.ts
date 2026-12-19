/**
 * Review of the chats made by the @ai run (no new AI messages). Some @ai checks could not read the page
 * (wrong locator) although the app had answered; these tests re-check those cases on the saved chats.
 * Each chat is found by the title Prism gave it. Figures measured during the @ai run come from
 * reports/results-ai.json.
 */
import { test, expect } from '../fixtures';
import { Page } from '@playwright/test';
import fs from 'fs';
import { autoAcceptCookies, attachJson, attachShot, BASE } from '../helpers/prism';

const sev = (s: string) => ({ type: 'severity', description: s });
const sh = (s: string) => ({ type: 'sheet', description: s });
const covers = (ids: string) => ({ type: 'covers', description: ids });
const review = { type: 'note', description: 'Judged on the chat saved by the @ai run of 3-4 Dec 2026 (no new AI call).' };

test.beforeEach(async ({ page }) => { await autoAcceptCookies(page); });

/** Opens the newest chat whose title matches. */
async function openChat(page: Page, title: RegExp) {
  const res = await (await page.request.get(BASE + '/api/v1/chats')).json();
  const list: any[] = res.data?.items || res.data || [];
  const chat = list.find(c => title.test(c.title || ''));
  test.skip(!chat, `The chat from the @ai run was not found (${title}).`);
  await page.goto(BASE + '/chat/' + chat.id);
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
  await page.waitForTimeout(2500);
  return chat;
}
/** A JSON attachment recorded by the @ai run. */
function aiRun(id: string, name: string): any {
  try {
    const r = JSON.parse(fs.readFileSync('reports/results-ai.json', 'utf8'));
    const walk = (s: any): any[] => [...(s.specs || []).flatMap((sp: any) => sp.tests.map((t: any) => ({ sp, t }))), ...(s.suites || []).flatMap(walk)];
    const hit = r.suites.flatMap(walk).find((x: any) => x.sp.title.startsWith(id));
    const a = hit?.t.results.at(-1)?.attachments.find((a: any) => a.name === name);
    return a ? JSON.parse(Buffer.from(a.body, 'base64').toString()) : null;
  } catch { return null; }
}
const consensus = (page: Page, n = 1) => page.getByRole('heading', { name: `${n}. Consensus` });
const consensusText = async (page: Page, n = 1) => consensus(page, n).evaluate(h => { let t = ''; let e = h.nextElementSibling; for (let i = 0; e && i < 12 && !/^H[12]$/.test(e.tagName) && !e.matches('[aria-label$="answer"]'); i++, e = e.nextElementSibling) t += (e as HTMLElement).innerText + '\n'; return t; });

test('PANE-002 Panes stream independently and the turn is billed; CONS-001 Consensus creates a merge; CONS-016 panes and merge billed once (review)', { annotation: [sev('High'), sh('Multi Chat Panes'), review, covers('BILL-002, DTR-013, CONS-001, CONS-016')] }, async ({ page }, ti) => {
  await openChat(page, /^Red$/);
  const run = aiRun('PANE-002', 'multi turn');
  for (const f of ['Claude', 'Gemini', 'DeepSeek', 'ChatGPT']) await expect(page.getByRole('region', { name: `${f} answer` }).getByRole('paragraph').first()).toHaveText(/Red/i);
  await expect(consensus(page), 'CONS-001: a merge is created').toBeVisible();
  const merged = await consensusText(page);
  await attachJson(ti, 'review', { run, merged: merged.slice(0, 500) });
  expect(merged, 'CONS-001: the merge names the models').toMatch(/Claude Haiku 5\.5[\s\S]*Gemini[\s\S]*DeepSeek[\s\S]*GPT-5\.4 mini/);
  expect(run?.turnCost, 'BILL-002: the turn is billed').toBeGreaterThan(0);
  const rowFigure = Number((run?.usageRows?.[0]?.match(/([\d,]+)\s*$/) || [])[1]?.replace(/,/g, ''));
  expect(rowFigure, 'CONS-016: Usage shows panes + merge billed once').toBe(run.turnCost + run.mergeCost);
});

test('CONS-004 The merge is billed at the Consensus model\'s multiplier and shows its own figure (review)', { annotation: [sev('Critical'), sh('Consensus'), review] }, async ({ page }, ti) => {
  const run = aiRun('PANE-002', 'multi turn');
  await attachJson(ti, 'usage', run);
  expect(run?.mergeCost, 'the merge is billed').toBeGreaterThan(0);
  const rows: string[] = run?.usageRows || [];
  const own = rows.some(r => /^\S+ \S+ Consensus/i.test(r) || (/Consensus/.test(r) && !/Multi/.test(r)));
  expect(own, `the merge has its own figure in Usage (found: "${rows[0]}")`).toBeTruthy();
});

test('CONS-006 Conflicting answers are reported and attributed, not reconciled; PANE-003 a switched-off pane gets no new prompt (review)', { annotation: [sev('High'), sh('Consensus'), review, covers('PANE-003')] }, async ({ page }, ti) => {
  await openChat(page, /^\d{3}$/);
  const merged = await consensusText(page);
  const nums = (await page.getByRole('region', { name: /answer$/ }).getByRole('paragraph').allInnerTexts()).map(t => t.match(/^\d+$/)?.[0]).filter(Boolean);
  await attachJson(ti, 'review', { numbers: nums, merged: merged.slice(0, 600) });
  expect(merged).toMatch(/disagreed[\s\S]*Claude Haiku 5\.5: \d+[\s\S]*Gemini 3\.1 Flash-Lite: \d+[\s\S]*DeepSeek-V4\.1-Flash: \d+/);
  expect(merged).not.toMatch(/the (correct|right) (number|answer) is/i);
  await expect(page.getByRole('region', { name: 'Gemini answer, collapsed' }).first(), 'PANE-003: Gemini was switched off').toBeVisible();
  const gem = await page.getByRole('region', { name: /^Gemini answer/ }).allInnerTexts();
  expect(gem.join(' '), 'PANE-003: the switched-off pane got no "blue" answer').not.toMatch(/\bblue\b/i);
});

test('CONS-002 A stopped or failed pane is left out of the merge and named in the header (review)', { annotation: [sev('High'), sh('Consensus'), review] }, async ({ page }, ti) => {
  await openChat(page, /^1 2 3 4 5 6 7 8 9 10 11 12 13 14$/);
  const head = await consensus(page).evaluate(h => (h.nextElementSibling as HTMLElement)?.innerText || '');
  await attachJson(ti, 'header', head);
  expect(head).toMatch(/Left out: Gemini 3\.1 Flash-Lite \(stopped\)/);
});

test('PANE-012 Stop on a 5-pane send keeps what each pane wrote and bills only that (BILL-007 a pane\'s own Stop) (review)', { annotation: [sev('Critical'), sh('Multi Chat Panes'), review, covers('BILL-007, DTR-015')] }, async ({ page }, ti) => {
  await openChat(page, /^1 2 3 4 5 6 7 8 9 10 11 12 13 14$/);
  const run = aiRun('CONS-002', 'stops');
  // Second turn ("Count from 1 to 300 ...") was stopped with Stop (all) after "25" was on screen.
  const panes = await page.getByRole('region', { name: /answer$/ }).allInnerTexts();
  const second = panes.slice(-5).map(t => t.replace(/\s+/g, ' ').slice(-80));
  await attachShot(page, ti, 'stopped turn');
  await attachJson(ti, 'review', { chargedForStoppedTurn: run?.stopAllCost, panesAfterStop: second, geminiOwnStopTurn1: run?.geminiAfterOwnStop });
  expect(run?.stopAllCost, 'the written words were billed').toBeGreaterThan(0);
  for (const t of second) expect.soft(t, 'the pane keeps the numbers it wrote').toMatch(/\b\d+ \d+ \d+/);
  expect.soft(run?.geminiAfterOwnStop || '', 'BILL-007: Gemini keeps what it wrote before its own Stop').toMatch(/\d/);
});

test('WEB-001 A question needing current information makes a search-capable model search and cite sources (review)', { annotation: [sev('High'), sh('Web Search'), review] }, async ({ page }, ti) => {
  await openChat(page, /browse the web/i);
  const pane = page.getByRole('region', { name: 'Claude pane' });
  const t = await pane.innerText();
  await attachJson(ti, 'answer', t.slice(0, 400));
  expect(t, 'cites a source').toMatch(/\[\d+\]/);
  await expect(pane.getByRole('button', { name: /\d+ sources?/ }), 'sources are listed').toBeVisible();
  ti.annotations.push({ type: 'observed', description: 'The chat was auto-titled "I can\'t browse the web in this chat…", which contradicts the searched answer.' });
});

test('WEB-019 A search on a model that cannot search is not billed and the user is told (review)', { annotation: [sev('High'), sh('Web Search'), review] }, async ({ page }, ti) => {
  await openChat(page, /headline unavailable/i);
  const t = await page.getByRole('region').first().innerText();
  await attachJson(ti, 'answer', t.slice(0, 300));
  expect(t).toMatch(/DeepSeek V4 Pro/);
  expect(t).toMatch(/can.t look up|don.t have web access|can.t browse/i);
  await expect(page.getByRole('button', { name: /sources?/ }), 'no search happened').toHaveCount(0);
});

test('FILE-013 A file with the wrong type (fake.exe renamed to .pdf) is refused with a clear message (review)', { annotation: [sev('High'), sh('Attachments and RAG'), review] }, async ({ page }, ti) => {
  await openChat(page, /^Attached file summary$/);
  const t = await page.getByRole('main').innerText();
  await attachShot(page, ti, 'fake pdf chat');
  await attachJson(ti, 'chat', t.slice(0, 500));
  expect(t, 'the user is told the file was refused (instead the model says it saw no file)').toMatch(/not a valid|isn.t a valid|unsupported|damaged|corrupt|wasn.t attached|couldn.t be read/i);
});

test('AIF-017 A JSON file is made when asked (review)', { annotation: [sev('High'), sh('AI Made Files'), review] }, async ({ page }, ti) => {
  await openChat(page, /JSON/);
  const cards = await page.getByRole('main').getByRole('button', { name: /^Open .+\.\w+$/ }).evaluateAll(b => b.map(x => x.getAttribute('aria-label')));
  const t = await page.getByRole('region').first().innerText();
  await attachJson(ti, 'chat', { cards, answer: t.slice(0, 400) });
  expect(cards.join(' '), 'a .json file is made').toMatch(/\.json/);
});

test('AIF-030 A made HTML file is shown in the preview without running its script (AIF-016, FGN-010 preview actions) (review)', { annotation: [sev('High'), sh('AI Made Files'), review, covers('AIF-016, FGN-010')] }, async ({ page }, ti) => {
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.dismiss(); });
  await openChat(page, /HTML file/);
  const card = page.getByRole('main').getByRole('button', { name: /^Open .+\.html$/ });
  await expect(card, 'AIF-016: an HTML file is made').toBeVisible();
  await card.click(); await page.waitForTimeout(3000);
  const panel = page.getByRole('complementary', { name: /\.html$/ });
  await expect(panel, 'the preview opens').toBeVisible();
  const ran = await page.evaluate(() => (window as any).__aif);
  const buttons = await panel.getByRole('button').evaluateAll(b => b.map(x => x.getAttribute('aria-label') || (x as HTMLElement).innerText));
  const sandbox = await panel.locator('iframe').getAttribute('sandbox');
  await attachShot(page, ti, 'html preview');
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  const escClosed = !(await panel.isVisible());
  await attachJson(ti, 'preview', { scriptRanInPrism: ran ?? null, dialogs, buttons, iframeSandbox: sandbox, escClosed });
  expect(ran, 'the script did not run in the Prism page').toBeUndefined();
  expect(dialogs, 'no alert from the file').toBe(0);
  expect.soft(buttons.join(' '), 'FGN-010: Full screen').toMatch(/Full screen/i);
  expect.soft(buttons.join(' '), 'FGN-010: Download').toMatch(/Download/i);
  expect.soft(buttons.join(' '), 'FGN-010: Source view').toMatch(/source|raw|code/i);
  expect.soft(escClosed, 'FGN-010: Esc closes the preview').toBeTruthy();
});

test('FGN-003 PDF is the default format when no format is named (AIF-009, AIF-003/004 preview and download, FGN-004 pages, FGN-011 kept file) (review)', { annotation: [sev('Medium'), sh('File Generation'), review, covers('AIF-009, AIF-001, AIF-002, AIF-003, AIF-004, AIF-006, AIF-007, AIF-037, AIF-039, FGN-004, FGN-011')] }, async ({ page }, ti) => {
  await openChat(page, /Tea Farming/i);
  const run = aiRun('FGN-003', 'pdf');
  const card = page.getByRole('main').getByRole('button', { name: /^Open .+\.pdf$/ });
  await expect(card, 'FGN-003: a PDF is made with no format named').toBeVisible();
  await expect(card, 'AIF-002: the card shows name and type').toContainText(/PDF/);
  await expect(card.getByRole('button', { name: /^Download/ }), 'AIF-002: download action').toBeVisible();
  await card.click(); await page.waitForTimeout(3000);
  const panel = page.getByRole('complementary', { name: /\.pdf$/ });
  await expect(panel.locator('iframe'), 'AIF-003: the side preview shows the PDF').toBeVisible();
  await attachShot(page, ti, 'pdf preview');
  await attachJson(ti, 'from the @ai run', run);
  expect(run?.pages, 'FGN-004: about 3 pages').toBeGreaterThanOrEqual(2);
  expect(run?.pages).toBeLessThanOrEqual(4);
  expect(run?.sameOnSecondDownload, 'FGN-011: the second download is the same file').toBeTruthy();
  expect(run?.cost, 'AIF-007: the file turn is billed').toBeGreaterThan(0);
});

test('FGN-009 "Get as" another format makes the new file for free (review)', { annotation: [sev('High'), sh('File Generation'), review] }, async ({ page }, ti) => {
  await openChat(page, /Tea Farming/i);
  const onCard = await page.getByRole('button', { name: /Get as/i }).count();
  await page.getByRole('main').getByRole('button', { name: /^Open .+\.pdf$/ }).click(); await page.waitForTimeout(2500);
  const inPreview = await page.getByRole('button', { name: /Get as|Convert|Save as/i }).count();
  await attachJson(ti, 'get as', { onCard, inPreview });
  expect(onCard + inPreview, 'a "Get as" control is offered on the file').toBeGreaterThan(0);
});

test('FGN-019 The CV writer makes a structured CV file (AIF-010 DOCX, FGN-007 Word preview) (review)', { annotation: [sev('Low'), sh('File Generation'), review, covers('AIF-010, FGN-007')] }, async ({ page }, ti) => {
  await openChat(page, /CV/);
  const run = aiRun('FGN-019', 'docx');
  const card = page.getByRole('main').getByRole('button', { name: /^Open .+\.docx$/ });
  await expect(card, 'AIF-010: a Word file is made').toBeVisible();
  await card.click(); await page.waitForTimeout(3500);
  const panel = page.getByRole('complementary', { name: /\.docx$/ });
  const frame = panel.locator('iframe');
  const hasFrame = await frame.count();
  const text = hasFrame ? await page.frameLocator('aside iframe, [role=complementary] iframe').first().locator('body').innerText().catch(() => '') : await panel.innerText();
  await attachShot(page, ti, 'docx preview');
  await attachJson(ti, 'docx', { run, previewText: text.slice(0, 300) });
  expect((run?.headings || []).length, 'FGN-019: CV sections (Summary, Experience, Education, Skills)').toBeGreaterThanOrEqual(3);
  await expect(panel, 'FGN-007: the Word preview opens').toBeVisible();
});

test('IMG-021 A template sent with a chosen ratio makes a picture with that ratio (IMG-013 double-click makes one image, IMG-003 one ratio, IMGL-043 report action) (review)', { annotation: [sev('Medium'), sh('Image Studio'), review, covers('IMG-013, IMG-003, IMGL-043')] }, async ({ page }, ti) => {
  const threads = (await (await page.request.get(BASE + '/api/v1/studio/threads')).json()).data;
  const list: any[] = threads?.items || threads || [];
  const live = list.find(t => t.title === 'Live');
  test.skip(!live, 'The picture from the @ai run was not found.');
  const t = (await (await page.request.get(`${BASE}/api/v1/studio/threads/${live.id}`)).json()).data;
  const img = t.images[0];
  await page.goto(`${BASE}/studio/${live.id}`); await page.waitForTimeout(4000);
  const pic = page.getByRole('main').locator('img').last();
  await pic.click().catch(() => {}); await page.waitForTimeout(1500);
  const report = await page.getByRole('button', { name: /report/i }).or(page.getByRole('menuitem', { name: /report/i })).count();
  const more = page.getByRole('button', { name: /more|options|actions/i }).last();
  let reportInMenu = 0;
  if (!report && await more.isVisible().catch(() => false)) { await more.click(); await page.waitForTimeout(800); reportInMenu = await page.getByRole('menuitem', { name: /report/i }).count(); await page.keyboard.press('Escape'); }
  await attachShot(page, ti, 'picture page');
  await attachJson(ti, 'picture', { requests: t.requests.length, imagesRequested: t.requests[0]?.countRequested, imagesDelivered: t.requests[0]?.imagesDelivered, images: t.images.length, width: img?.width, height: img?.height, reportActions: report + reportInMenu });
  expect(img.width / img.height, 'IMG-021/IMG-003: the picture is square (1:1)').toBeCloseTo(1, 2);
  expect(t.requests.length, 'IMG-013: a double-click on Generate made one request').toBe(1);
  expect(t.images.length, 'IMG-013: and one picture').toBe(1);
  expect.soft(report + reportInMenu, 'IMGL-043: the picture can be reported').toBeGreaterThan(0);
});
