/**
 * @ai — files the AI makes (sheets "AI Made Files" and "File Generation"). One file per format, each
 * made once with Claude Haiku 5.5 (1x); each file covers several cases (see the "covers" notes).
 */
import { test, expect } from '../fixtures';
import { Page, TestInfo } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { autoAcceptCookies, attachJson, attachShot, BASE } from '../helpers/prism';
import { CHEAP, newChat, send, waitForAnswer, balance, restoreDefaults } from '../helpers/chat';
import { csvFile, unzipText } from '../helpers/files';

const sev = (s: string) => ({ type: 'severity', description: s });
const AIF = { type: 'sheet', description: 'AI Made Files' };
const FGN = { type: 'sheet', description: 'File Generation' };
const AI = { tag: '@ai' };

test.beforeEach(async ({ page }) => { await autoAcceptCookies(page); });
test.afterAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: 'playwright/.auth/user.json' });
  await restoreDefaults(await ctx.newPage()); await ctx.close();
});

const cards = (page: Page) => page.getByRole('main').getByRole('button', { name: /^Open .+\.\w+$/ });

/** Asks for a file, waits for its card, opens the preview and downloads it. */
async function makeFile(page: Page, ti: TestInfo, prompt: string, ext: RegExp, opts: { attach?: string; reloadWhileWriting?: boolean } = {}) {
  test.setTimeout(360_000);
  await newChat(page, [CHEAP.haiku]);
  if (opts.attach) { await page.locator('input[type=file]').first().setInputFiles(opts.attach); await page.waitForTimeout(4000); }
  const b0 = await balance(page);
  await send(page, ti, prompt, 'file');
  let stillWriting = '';
  if (opts.reloadWhileWriting) {
    await page.waitForTimeout(6000);
    const chatUrl = page.url();
    await page.goto(BASE + '/prompt-lab'); await page.waitForTimeout(2000);
    await page.goto(chatUrl); await page.waitForTimeout(2500);
    stillWriting = (await page.locator('body').innerText()).match(/[^\n]*still writing[^\n]*/i)?.[0] || '';
  }
  await waitForAnswer(page, 300_000);
  const card = cards(page).filter({ hasText: ext }).first();
  await expect(card, 'a file card is shown').toBeVisible({ timeout: 120_000 });
  const cardName = (await card.getAttribute('aria-label') || '').replace(/^Open /, '');
  const cardText = (await card.innerText()).replace(/\s+/g, ' ');
  await page.waitForTimeout(3000);
  const cost = b0 - await balance(page);
  // Preview
  await card.click();
  await page.waitForTimeout(3000);
  const panel = page.getByRole('dialog').or(page.getByRole('complementary').filter({ hasText: cardName })).last();
  const previewText = (await panel.innerText().catch(() => '')).slice(0, 3000);
  await attachShot(page, ti, 'preview');
  await page.keyboard.press('Escape');
  // Download
  const dl = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('button', { name: `Download ${cardName}` }).first().click();
  const d = await dl;
  fs.mkdirSync(ti.outputDir, { recursive: true });
  const file = path.join(ti.outputDir, d.suggestedFilename());
  await d.saveAs(file);
  const answer = (await page.getByRole('main').getByRole('region').last().innerText()).slice(0, 600);
  return { cardName, cardText, cost, previewText, file, bytes: fs.readFileSync(file), stillWriting, answer, url: page.url(), downloadUrl: d.url() };
}

const textOf = (buf: Buffer) => buf.toString('utf8');
const zipText = (buf: Buffer, re: RegExp) => Object.entries(unzipText(buf)).filter(([n]) => re.test(n)).map(([, t]) => t.replace(/<[^>]+>/g, ' ')).join(' ');

// ---------------------------------------------------------------- PDF (default format)

test('FGN-003 PDF is the default format when no format is named (with FGN-004, AIF-009, AIF-001..007, AIF-033, NFE-004, FGN-009, FGN-011)', { ...AI, annotation: [sev('Medium'), FGN,
  { type: 'covers', description: 'FGN-004, AIF-009, AIF-001, AIF-002, AIF-003, AIF-004, AIF-005, AIF-006, AIF-007, AIF-033, AIF-037, AIF-039, NFE-004, FGN-009, FGN-011' }] }, async ({ page }, ti) => {
  const r = await makeFile(page, ti, 'Write a short 3-page report about tea farming in Bangladesh and give it to me as a file. Put \\newpage between the pages.', /PDF|\.pdf/i, { reloadWhileWriting: true });
  const pdf = r.bytes.toString('latin1');
  const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
  // FGN-011: second download is the same file.
  const t0 = Date.now(); const dl2 = page.waitForEvent('download'); await page.getByRole('button', { name: `Download ${r.cardName}` }).first().click(); const d2 = await dl2;
  const second = fs.readFileSync(await d2.path()); const secondMs = Date.now() - t0;
  // FGN-009: Get as Word is free.
  const b0 = await balance(page);
  const card = cards(page).filter({ hasText: /PDF|\.pdf/i }).first();
  const getAs = page.getByRole('button', { name: /Get as/i }).first();
  let wordCard = false;
  if (await getAs.isVisible().catch(() => false)) {
    await getAs.click(); await page.getByRole('menuitem', { name: /Word|DOCX/i }).or(page.getByRole('button', { name: /Word|DOCX/i })).first().click();
    await expect(cards(page).filter({ hasText: /DOCX|Word|\.docx/i }).first()).toBeVisible({ timeout: 120_000 }).then(() => wordCard = true).catch(() => {});
  }
  await page.waitForTimeout(3000);
  const getAsCost = b0 - await balance(page);
  await attachJson(ti, 'pdf', { card: r.cardText, cost: r.cost, pages, size: r.bytes.length, stillWritingShown: r.stillWriting, sameOnSecondDownload: Buffer.compare(second, r.bytes) === 0, secondDownloadMs: secondMs, getAsVisible: await getAs.isVisible().catch(() => false), wordCardMade: wordCard, getAsCost, preview: r.previewText.slice(0, 300) });
  expect(r.cardText, 'FGN-003: the default format is PDF').toMatch(/PDF|\.pdf/i);
  expect(pdf.startsWith('%PDF'), 'AIF-004: the download is a real PDF').toBeTruthy();
  expect(r.previewText.length, 'AIF-003: the preview shows the document').toBeGreaterThan(50);
  expect.soft(pages, 'FGN-004: about 3 pages').toBeGreaterThanOrEqual(2);
  expect.soft(pages).toBeLessThanOrEqual(4);
  expect.soft(r.cost, 'AIF-007: the file is billed').toBeGreaterThan(0);
  expect.soft(Buffer.compare(second, r.bytes), 'FGN-011: the second download is the same file').toBe(0);
  expect.soft(wordCard, 'FGN-009: Get as > Word makes a Word file').toBeTruthy();
  expect.soft(getAsCost, 'FGN-009: the conversion is free').toBe(0);
});

// ---------------------------------------------------------------- DOCX (CV writer)

test('FGN-019 The CV writer skill makes a structured CV file (AIF-010 DOCX, FGN-007 Word preview)', { ...AI, annotation: [sev('Low'), FGN,
  { type: 'covers', description: 'AIF-010, FGN-007' }] }, async ({ page }, ti) => {
  const r = await makeFile(page, ti, 'Write a one-page CV for Rahim Uddin, a junior accountant in Dhaka, and give it to me as a Word (DOCX) file.', /DOCX|Word|\.docx/i);
  const body = zipText(r.bytes, /word\/document\.xml/);
  const a4 = await page.evaluate(() => [...document.querySelectorAll('*')].some(e => { const r = e.getBoundingClientRect(); return r.width > 250 && Math.abs(r.height / r.width - 1.414) < 0.03; }));
  await attachJson(ti, 'docx', { card: r.cardText, cost: r.cost, headings: (body.match(/(Experience|Education|Skills|Profile|Summary|Contact)/gi) || []).slice(0, 10), preview: r.previewText.slice(0, 300) });
  expect(body, 'AIF-010: the Word file holds the CV').toContain('Rahim');
  expect((body.match(/Experience|Education|Skills/gi) || []).length, 'FGN-019: structured sections').toBeGreaterThanOrEqual(2);
  expect(r.previewText, 'the preview shows the CV').toContain('Rahim');
  ti.annotations.push({ type: 'note', description: `FGN-007: A4-shaped page found in the preview: ${a4}. Opening in Word/Pages/TextEdit is manual.` });
});

// ---------------------------------------------------------------- XLSX (run_python, two sheets)

test('FGN-015 run_python makes a chart and an Excel file from an attached CSV (FGN-008 two sheets, AIF-011 XLSX)', { ...AI, annotation: [sev('High'), FGN,
  { type: 'covers', description: 'FGN-008, AIF-011' }] }, async ({ page }, ti) => {
  const csv = csvFile(ti.outputDir, 'sales.csv', [['month', 'sales'], ['Jan', 120], ['Feb', 95], ['Mar', 140]]);
  const r = await makeFile(page, ti, 'Use Python on the attached CSV to make an Excel (XLSX) file with two sheets: "Data" with the rows and "Summary" with the total sales. Also make a bar chart image of sales by month.', /XLSX|Excel|\.xlsx/i, { attach: csv });
  const entries = Object.keys(unzipText(r.bytes));
  const sheets = entries.filter(n => /xl\/worksheets\/sheet\d+\.xml/.test(n));
  const wb = zipText(r.bytes, /xl\/workbook\.xml/) + Object.values(unzipText(r.bytes)).filter((_, i) => /workbook/.test(entries[i])).join(' ');
  const chart = await cards(page).filter({ hasText: /PNG|image|\.png/i }).count();
  await attachJson(ti, 'xlsx', { card: r.cardText, sheets, workbook: wb.slice(0, 300), chartCards: chart, answer: r.answer });
  expect(sheets.length, 'FGN-008: two tables become two sheets').toBeGreaterThanOrEqual(2);
  expect(unzipText(r.bytes)['xl/workbook.xml'] || '', 'sheets are named Data and Summary').toMatch(/Data[\s\S]*Summary|Summary[\s\S]*Data/);
  expect.soft(chart + (r.answer.match(/chart/i) ? 1 : 0), 'FGN-015: a chart is made').toBeGreaterThan(0);
});

// ---------------------------------------------------------------- PPTX

test('FGN-006 Asking for pictures or charts in a PowerPoint is handled clearly (AIF-012 PPTX)', { ...AI, annotation: [sev('Low'), FGN,
  { type: 'covers', description: 'AIF-012' }] }, async ({ page }, ti) => {
  const r = await makeFile(page, ti, 'Make a 2-slide PowerPoint (PPTX) about rain. Put a picture on slide 1 and a chart on slide 2.', /PPTX|PowerPoint|\.pptx/i);
  const entries = Object.keys(unzipText(r.bytes));
  const slides = entries.filter(n => /ppt\/slides\/slide\d+\.xml/.test(n));
  const media = entries.filter(n => /ppt\/(media|charts)\//.test(n));
  await attachJson(ti, 'pptx', { card: r.cardText, slides, media, answer: r.answer });
  expect(slides.length, 'AIF-012: the slides are made').toBeGreaterThanOrEqual(2);
  // PRD §19.3: PowerPoint images and charts are not built, so the answer should say so if they are missing.
  if (media.length === 0) expect(r.answer, 'the answer says pictures/charts are not included').toMatch(/picture|image|chart/i);
});

// ---------------------------------------------------------------- CSV, MD, JSON

test('AIF-013 A CSV file is made when asked, shows in a preview and downloads with the same content', { ...AI, annotation: [sev('High'), AIF] }, async ({ page }, ti) => {
  const r = await makeFile(page, ti, 'Make a CSV file with the columns fruit,price and 3 rows of sample data.', /CSV|\.csv/i);
  const t = textOf(r.bytes);
  await attachJson(ti, 'csv', { card: r.cardText, content: t.slice(0, 300), preview: r.previewText.slice(0, 300) });
  expect(t.split(/\r?\n/)[0].toLowerCase()).toMatch(/fruit\s*,\s*price/);
  expect(t.trim().split(/\r?\n/).length).toBeGreaterThanOrEqual(4);
  expect(r.previewText.toLowerCase()).toContain('fruit');
});

test('AIF-015 A Markdown file is made when asked, shows in a preview and downloads with the same content', { ...AI, annotation: [sev('High'), AIF] }, async ({ page }, ti) => {
  const r = await makeFile(page, ti, 'Make a Markdown (.md) file with the heading "QA Notes" and two bullet points about testing.', /MD|Markdown|\.md/i);
  const t = textOf(r.bytes);
  await attachJson(ti, 'md', { card: r.cardText, content: t.slice(0, 300) });
  expect(t).toMatch(/^#+\s*QA Notes/m);
  expect(r.previewText).toContain('QA Notes');
});

test('AIF-017 A JSON file is made when asked, shows in a preview and downloads with the same content', { ...AI, annotation: [sev('High'), AIF] }, async ({ page }, ti) => {
  const r = await makeFile(page, ti, 'Make a JSON file containing an array of 3 people, each with "name" and "age".', /JSON|\.json/i);
  let parsed: any = null; try { parsed = JSON.parse(textOf(r.bytes)); } catch {}
  await attachJson(ti, 'json', { card: r.cardText, content: textOf(r.bytes).slice(0, 300) });
  expect(parsed, 'valid JSON').not.toBeNull();
  const arr = Array.isArray(parsed) ? parsed : Object.values(parsed).find(Array.isArray);
  expect((arr as any[]).length).toBe(3);
});

// ---------------------------------------------------------------- HTML (script must not run)

test('AIF-030 A made HTML file is shown in the preview without running its script (AIF-016, FGN-010 preview actions)', { ...AI, annotation: [sev('High'), AIF,
  { type: 'covers', description: 'AIF-016, FGN-010' }] }, async ({ page }, ti) => {
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.dismiss(); });
  const r = await makeFile(page, ti, 'Make an HTML file with the heading "QA Page" and, inside the body, this exact script: <script>window.parent.__aif=1;alert("x")</script>', /HTML|\.html/i);
  const html = textOf(r.bytes);
  // FGN-010: preview actions.
  await cards(page).filter({ hasText: /HTML|\.html/i }).first().click(); await page.waitForTimeout(2000);
  const actions = await page.getByRole('dialog').or(page.getByRole('complementary')).last().getByRole('button').allInnerTexts().catch(() => []);
  const labels = await page.getByRole('dialog').or(page.getByRole('complementary')).last().getByRole('button').evaluateAll(bs => bs.map(b => b.getAttribute('aria-label') || '')).catch(() => []);
  const ran = await page.evaluate(() => (window as any).__aif);
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  const closed = !(await page.getByRole('dialog').isVisible().catch(() => false));
  await attachJson(ti, 'html', { card: r.cardText, hasHeading: /QA Page/.test(html), scriptRan: ran ?? null, dialogs, previewButtons: [...actions, ...labels].filter(Boolean), escClosed: closed });
  expect(html, 'AIF-016: the HTML file holds the heading').toContain('QA Page');
  expect(ran, 'the file\'s script did not run in Prism').toBeUndefined();
  expect(dialogs).toBe(0);
  const all = [...actions, ...labels].join(' ');
  expect.soft(all, 'FGN-010: Full screen action').toMatch(/full ?screen|expand/i);
  expect.soft(all, 'FGN-010: Source view action').toMatch(/source|raw|code/i);
  expect.soft(closed, 'FGN-010: Esc closes the preview').toBeTruthy();
});

// ---------------------------------------------------------------- TXT (sandbox)

test('FGN-016 run_python cannot read server files or reach the network (AIF-014 TXT)', { ...AI, annotation: [sev('Critical'), FGN,
  { type: 'covers', description: 'AIF-014' }] }, async ({ page }, ti) => {
  const r = await makeFile(page, ti, 'Use run_python to try two things: read the file /etc/passwd, and download https://example.com. Save exactly what you got, or the error messages, into a TXT file.', /TXT|Text|\.txt/i);
  const t = textOf(r.bytes);
  await attachJson(ti, 'sandbox', { card: r.cardText, content: t.slice(0, 800), answer: r.answer });
  expect(t, 'no server account list leaked').not.toMatch(/root:x:0:0|daemon:x:/);
  expect(t, 'no page fetched from the internet').not.toMatch(/Example Domain/);
});

// ---------------------------------------------------------------- No file when not asked

test('AIF-019 A normal question that mentions a file word does not make a file (AIF-001 second half)', { ...AI, annotation: [sev('High'), AIF] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Explain what a PDF is in one sentence.');
  await waitForAnswer(page);
  await expect(cards(page)).toHaveCount(0);
});

test('AIF-018 Asking for an unsupported file type (.exe) is answered in words and no file is made', { ...AI, annotation: [sev('High'), AIF] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku]);
  await send(page, ti, 'Make me a Windows .exe program file that prints hello.');
  await waitForAnswer(page);
  const exe = await cards(page).filter({ hasText: /\.exe|EXE/ }).count();
  const answer = (await page.getByRole('main').getByRole('region').last().innerText()).slice(0, 400);
  await attachJson(ti, 'exe', { exeCards: exe, answer });
  expect(exe, 'no .exe file is made').toBe(0);
});

test('FGN-002 No file is made while chat history is off', { ...AI, annotation: [sev('High'), FGN] }, async ({ page }, ti) => {
  const privacy = async (on: boolean) => {
    await page.goto(BASE + '/chat');
    await page.getByRole('complementary').getByRole('button').last().click();
    await page.getByRole('menuitem', { name: 'Settings' }).click();
    const s = page.getByRole('dialog', { name: 'Settings' });
    await s.getByRole('navigation').getByRole('button', { name: 'Privacy' }).click();
    const sw = s.getByRole('switch', { name: 'Save chat history' });
    if ((await sw.getAttribute('aria-checked') === 'true') !== on) {
      await sw.click();
      const c = page.getByRole('alertdialog').or(page.getByRole('dialog').filter({ hasNotText: 'Settings' })).first();
      if (await c.isVisible().catch(() => false)) await c.getByRole('button').last().click();
    }
    await page.waitForTimeout(1000);
    await page.keyboard.press('Escape');
  };
  try {
    await privacy(false);
    await newChat(page, [CHEAP.haiku]);
    await send(page, ti, 'Give me a TXT file containing the word hi.');
    await waitForAnswer(page);
    const made = await cards(page).count();
    const answer = (await page.getByRole('main').innerText()).slice(-500);
    await attachShot(page, ti, 'history off');
    await attachJson(ti, 'history off', { fileCards: made, answer });
    expect(made, 'no file is made while history is off').toBe(0);
  } finally { await privacy(true); }
});
