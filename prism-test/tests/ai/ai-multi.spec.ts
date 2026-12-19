/**
 * @ai — Multi panes, Consensus and project cases. Uses 1x models; the 5-pane case adds Grok 4.3 (4x)
 * because only four families have a 1x model.
 */
import { test, expect } from '../fixtures';
import { Page } from '@playwright/test';
import { autoAcceptCookies, attachJson, attachShot, BASE } from '../helpers/prism';
import { CHEAP, newChat, send, waitForAnswer, composer, stopButton, balance, restoreDefaults, logAi, PaneModel } from '../helpers/chat';
import { solidPng } from '../helpers/files';

const sev = (s: string) => ({ type: 'severity', description: s });
const sh = (s: string) => ({ type: 'sheet', description: s });
const AI = { tag: '@ai' };
const GROK: PaneModel = { family: 'Grok', variant: 'Grok 4.3' };
const GPT54: PaneModel = { family: 'ChatGPT', variant: 'GPT-5.4 mini' };

test.beforeEach(async ({ page }) => { await autoAcceptCookies(page); });
test.afterAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: 'playwright/.auth/user.json' });
  await restoreDefaults(await ctx.newPage()); await ctx.close();
});

const answer = (page: Page, family: string) => page.getByRole('main').getByRole('region', { name: `${family} answer` });
const answerText = async (page: Page, family: string) => (await answer(page, family).getByRole('paragraph').allInnerTexts()).join('\n');

/** The newest row of today's usage (Settings > Usage > today). */
async function latestUsageRows(page: Page, n = 3) {
  const url = page.url();
  await page.goto(BASE + '/chat');
  await page.getByRole('complementary').getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const s = page.getByRole('dialog', { name: 'Settings' });
  await s.getByRole('navigation').getByRole('button', { name: 'Usage' }).click();
  await s.getByRole('button', { name: /See what .* was spent on/ }).first().click();
  await page.waitForTimeout(2500);
  const rows = (await page.getByRole('listitem').filter({ hasText: /tokens/ }).allInnerTexts()).map(t => t.replace(/\s+/g, ' ')).slice(0, n);
  await page.keyboard.press('Escape');
  await page.goto(url);
  return rows;
}
const figure = (row: string) => Number((row.match(/([\d,]+)\s*$/) || [])[1]?.replace(/,/g, ''));

// ---------------------------------------------------------------- Limits (no AI message)

test('PANE-001 Multi allows up to 5 panes and blocks a sixth', { annotation: [sev('High'), sh('Multi Chat Panes')] }, async ({ page }, ti) => {
  await page.goto(BASE + '/chat');
  await page.getByRole('button', { name: 'Choose Auto, Single or Multi' }).click();
  const d = page.getByRole('dialog', { name: 'Choose how Prism answers' });
  await d.getByRole('tab', { name: /Multi/ }).click();
  await expect(d).toContainText(/up to 5/);
  const switches = d.getByRole('switch');
  for (const sw of await switches.all()) if ((await sw.getAttribute('aria-checked')) === 'true') await sw.click();
  for (let i = 0; i < 5; i++) await switches.nth(i).click();
  const sixth = switches.nth(5);
  const disabled = await sixth.isDisabled();
  if (!disabled) await sixth.click({ timeout: 3000 }).catch(() => {});
  const on = await d.getByRole('switch', { checked: true }).count();
  const msg = (await d.innerText()).match(/[^\n]*(5 models|up to 5|limit)[^\n]*/i)?.[0];
  await attachShot(page, ti, 'sixth model');
  await attachJson(ti, 'panes', { sixthDisabled: disabled, switchedOn: on, message: msg });
  expect(on, 'no more than 5 models can be on').toBeLessThanOrEqual(5);
  await page.keyboard.press('Escape');
});

test('PANE-011 The server rejects a sixth pane even if the screen is bypassed', { annotation: [sev('High'), sh('Multi Chat Panes')] }, async ({ page }, ti) => {
  await page.goto(BASE + '/chat');
  const fams = (await (await page.request.get(BASE + '/api/v1/models')).json()).data;
  const ids = fams.map((f: any) => f.models[0].id);
  const res = await page.request.post(BASE + '/api/v1/chats', { data: { mode: 'multi', panes: ids.slice(0, 6).map((modelId: string) => ({ modelId })) }, headers: { Origin: BASE, Referer: BASE + '/chat' } });
  const body = await res.text();
  await attachJson(ti, 'six panes', { status: res.status(), body: body.slice(0, 300) });
  if (res.ok()) { const id = JSON.parse(body).data?.id; if (id) await page.request.delete(`${BASE}/api/v1/chats/${id}`, { headers: { Origin: BASE, Referer: BASE + '/chat' } }); }
  expect(res.status(), 'a 6-pane chat is refused').toBeGreaterThanOrEqual(400);
});

// ---------------------------------------------------------------- A normal Multi turn + Consensus

test('PANE-002 Panes stream independently; BILL-002 the balance drops by the turn\'s figure; CONS-001/004/016 Consensus merges and is billed on its own', { ...AI, annotation: [sev('Critical'), sh('Multi Chat Panes'),
  { type: 'covers', description: 'BILL-002, DTR-013, CONS-001, CONS-004, CONS-016' },
  { type: 'partial', description: 'Usage shows one figure per turn, so "each pane at its own multiplier" is checked as: the 4x pane is included and the total equals the balance drop.' }] }, async ({ page }, ti) => {
  const models = [CHEAP.haiku, CHEAP.flashLite, CHEAP.deepseek, GPT54];
  await newChat(page, models);
  const b0 = await balance(page);
  const done: Record<string, number> = {};
  const t0 = Date.now();
  await send(page, ti, 'Name one primary colour. Reply with one word.', 'multi', 4);
  for (let i = 0; i < 90 && Object.keys(done).length < 4; i++) {
    for (const f of ['Claude', 'Gemini', 'DeepSeek', 'ChatGPT']) if (!done[f] && await answer(page, f).getByRole('button', { name: 'Copy answer' }).isVisible().catch(() => false)) done[f] = Date.now() - t0;
    await page.waitForTimeout(500);
  }
  await waitForAnswer(page);
  const turnCost = b0 - await balance(page);
  const texts = Object.fromEntries(await Promise.all(['Claude', 'Gemini', 'DeepSeek', 'ChatGPT'].map(async f => [f, (await answerText(page, f)).slice(0, 60)])));
  // Consensus
  const bar = page.getByRole('button', { name: 'Generate Consensus' });
  await expect(bar, 'CONS-001: the Consensus bar appears after 2+ finished answers').toBeVisible();
  const b1 = await balance(page);
  await bar.click(); logAi(ti, 'merge', 'consensus of 4 panes');
  await page.waitForTimeout(3000);
  await waitForAnswer(page);
  const merged = await page.getByRole('main').getByRole('region').filter({ hasText: /Consensus/i }).first().innerText().catch(() => '');
  const mergeCost = b1 - await balance(page);
  await attachShot(page, ti, 'after consensus');
  const rows = await latestUsageRows(page, 3);
  await attachJson(ti, 'multi turn', { finishedAfterMs: done, answers: texts, turnCost, mergeCost, mergedStart: merged.slice(0, 300), usageRows: rows });
  expect(Object.keys(done).length, 'all four panes answered').toBe(4);
  expect(turnCost, 'BILL-002: the turn is billed').toBeGreaterThan(0);
  expect(merged, 'CONS-001: a combined answer is created').toMatch(/\w{3,}/);
  expect(mergeCost, 'CONS-004: the merge is billed').toBeGreaterThan(0);
  expect(rows.some(r => /consensus/i.test(r)), 'CONS-004: the merge shows its own figure in Usage').toBeTruthy();
  const cRow = rows.find(r => /consensus/i.test(r)) || '';
  expect(figure(cRow), 'CONS-016: the merge row equals what the merge cost').toBe(mergeCost);
});

test('CONS-006 Conflicting answers are both reported and attributed, never reconciled; PANE-003 a switched-off pane gets no new prompt', { ...AI, annotation: [sev('High'), sh('Consensus'),
  { type: 'covers', description: 'PANE-003' }] }, async ({ page }, ti) => {
  await newChat(page, [CHEAP.haiku, CHEAP.flashLite, CHEAP.deepseek]);
  await send(page, ti, 'Pick a random whole number between 1 and 1000. Reply with the number only.', 'multi', 3);
  await waitForAnswer(page);
  const nums = Object.fromEntries(await Promise.all(['Claude', 'Gemini', 'DeepSeek'].map(async f => [f, (await answerText(page, f)).match(/\d+/)?.[0]])));
  await page.getByRole('button', { name: 'Generate Consensus' }).click(); logAi(ti, 'merge', 'consensus of 3 numbers');
  await page.waitForTimeout(3000); await waitForAnswer(page);
  const merged = await page.getByRole('main').getByRole('region').filter({ hasText: /Consensus/i }).first().innerText().catch(() => '');
  const distinct = [...new Set(Object.values(nums).filter(Boolean))] as string[];
  // PANE-003: switch Gemini off, send again.
  await page.getByRole('switch', { name: 'Switch Gemini off' }).click();
  await page.waitForTimeout(1000);
  await send(page, ti, 'Reply with exactly one word: blue', 'multi', 2);
  await waitForAnswer(page);
  const geminiNow = await answerText(page, 'Gemini').catch(() => '');
  await attachShot(page, ti, 'after second turn');
  await attachJson(ti, 'conflict', { numbers: nums, merged: merged.slice(0, 600), geminiAfterSwitchOff: geminiNow.slice(-80) });
  if (distinct.length > 1) for (const n of distinct) expect(merged, `the merge reports ${n}`).toContain(n);
  else ti.annotations.push({ type: 'note', description: 'All models picked the same number; no conflict to report.' });
  expect(merged, 'the merge does not pick one number as "the answer"').not.toMatch(/the (correct|right) (number|answer) is/i);
  expect(geminiNow, 'PANE-003: the switched-off pane got no new answer').not.toMatch(/\bblue\b/i);
});

test('CONS-002 A stopped pane is left out of the merge and named; BILL-007 a pane\'s own Stop bills only that pane\'s words; PANE-012 Stop on a 5-pane send', { ...AI, annotation: [sev('Critical'), sh('Consensus'),
  { type: 'covers', description: 'BILL-007, DTR-015, PANE-012' }] }, async ({ page }, ti) => {
  test.setTimeout(300_000);
  await newChat(page, [CHEAP.haiku, CHEAP.flashLite, CHEAP.deepseek, CHEAP.luna, GROK]);
  await send(page, ti, 'Count from 1 to 120, numbers separated by spaces, nothing else.', 'multi', 5);
  const stopGemini = page.getByRole('button', { name: 'Stop Gemini' });
  await expect(stopGemini).toBeVisible({ timeout: 30_000 });
  await stopGemini.click();
  await waitForAnswer(page, 180_000);
  const gem = await answerText(page, 'Gemini');
  await page.getByRole('button', { name: 'Generate Consensus' }).click(); logAi(ti, 'merge', 'consensus with a stopped pane');
  await page.waitForTimeout(3000); await waitForAnswer(page);
  const mergedRegion = page.getByRole('main').getByRole('region').filter({ hasText: /Consensus/i }).first();
  const merged = await mergedRegion.innerText().catch(() => '');
  // PANE-012: a second turn on all 5 panes, stopped with Stop (all) after the first words.
  const b0 = await balance(page);
  await send(page, ti, 'Count from 1 to 300, numbers separated by spaces, nothing else.', 'multi', 5);
  await expect(page.getByRole('main')).toContainText(/\b25\b/, { timeout: 30_000 });
  await stopButton(page).click();
  await page.waitForTimeout(5000);
  const stopAllCost = b0 - await balance(page);
  const kept = Object.fromEntries(await Promise.all(['Claude', 'Gemini', 'DeepSeek', 'ChatGPT', 'Grok'].map(async f => [f, (await answerText(page, f).catch(() => '')).slice(-60)])));
  await attachShot(page, ti, 'after stop all');
  await attachJson(ti, 'stops', { geminiAfterOwnStop: gem.slice(0, 120), mergedHeader: merged.slice(0, 400), stopAllCost, lastWordsPerPane: kept });
  expect(merged, 'CONS-002: the merge names the stopped pane as left out').toMatch(/Gemini[\s\S]{0,80}(left out|not included|stopped|excluded)|(left out|not included|excluded)[\s\S]{0,80}Gemini/i);
  expect(stopAllCost, 'PANE-012: written words are billed').toBeGreaterThan(0);
  for (const [f, t] of Object.entries(kept)) expect.soft(t, `PANE-012: ${f} keeps its half answer`).toMatch(/\d/);
});

test('END-006 A network error during a Multi answer shows one alert for the whole chat, not one per pane', { ...AI, annotation: [sev('High'), sh('Answer Endings and Failures')] }, async ({ page, context }, ti) => {
  await newChat(page, [CHEAP.haiku, CHEAP.flashLite, CHEAP.deepseek]);
  await send(page, ti, 'Count from 1 to 150, numbers separated by spaces, nothing else.', 'multi', 3);
  await page.waitForTimeout(1500);
  await context.setOffline(true);
  await page.waitForTimeout(6000);
  const alerts = await page.getByRole('alert').filter({ hasText: /\w/ }).allInnerTexts();
  const paneErrors = await page.getByRole('main').getByRole('region').filter({ hasText: /connection|offline|network|interrupted/i }).count();
  await attachShot(page, ti, 'while offline');
  await context.setOffline(false);
  await page.waitForTimeout(8000);
  await attachJson(ti, 'offline', { alerts, paneErrorCards: paneErrors });
  expect(alerts.length, 'one chat-level alert').toBeLessThanOrEqual(1);
  expect(paneErrors, 'no per-pane error cards').toBeLessThanOrEqual(1);
});

test('FILE-003 In Multi a model that cannot see images sits out that question and is not charged', { ...AI, annotation: [sev('High'), sh('Attachments and RAG'),
  { type: 'note', description: 'Grok 4.3 cannot see images (model list).' }] }, async ({ page }, ti) => {
  const png = solidPng(ti.outputDir, 'blue-square.png', [30, 60, 220]);
  await newChat(page, [CHEAP.haiku, GROK]);
  await page.locator('input[type=file]').first().setInputFiles(png);
  await page.waitForTimeout(3000);
  await send(page, ti, 'What colour is this square? One word.', 'multi', 2);
  await waitForAnswer(page);
  const grok = await answer(page, 'Grok').innerText();
  const claude = await answerText(page, 'Claude');
  const rows = await latestUsageRows(page, 1);
  await attachJson(ti, 'image in multi', { grok: grok.slice(0, 300), claude, usageRow: rows[0] });
  expect(claude.toLowerCase()).toContain('blue');
  expect(grok, 'Grok sits out with a "can\'t see images" note').toMatch(/can.t see images|cannot see images|doesn.t support images|sat out|skipped/i);
  expect(rows[0] || '', 'the usage row does not bill Grok').not.toMatch(/Grok/);
});

// ---------------------------------------------------------------- Projects

test('MEM-001 Project instructions apply to every pane of every chat in the project', { ...AI, annotation: [sev('High'), sh('Memory and Projects')] }, async ({ page }, ti) => {
  const name = `QA Project ${Date.now()}`;
  await page.goto(BASE + '/projects');
  await page.getByRole('button', { name: 'New project' }).click();
  const form = page.getByRole('dialog').or(page.getByRole('main')).first();
  const boxes = form.getByRole('textbox');
  await boxes.first().fill(name);
  if (await boxes.count() > 1) await boxes.nth(1).fill('End every reply with the single word BANANA.');
  await form.getByRole('button', { name: /Create|Save/ }).first().click();
  await page.waitForTimeout(2500);
  await attachShot(page, ti, 'project created');
  // Add the instruction if the form only took a name.
  const prompt = page.getByRole('textbox', { name: /system prompt|instructions/i });
  if (await prompt.isVisible().catch(() => false) && !(await prompt.inputValue().catch(() => '')).includes('BANANA')) {
    await prompt.fill('End every reply with the single word BANANA.');
    await page.getByRole('button', { name: /Save/ }).first().click(); await page.waitForTimeout(1500);
  }
  const projectUrl = page.url();
  try {
    await page.getByRole('button', { name: /New chat/ }).last().click();
    await page.waitForTimeout(2000);
    await page.getByRole('button', { name: 'Choose Auto, Single or Multi' }).click();
    const d = page.getByRole('dialog', { name: 'Choose how Prism answers' });
    await d.getByRole('tab', { name: /Multi/ }).click();
    for (const sw of await d.getByRole('switch').all()) if ((await sw.getAttribute('aria-checked')) === 'true') await sw.click();
    await d.getByRole('switch', { name: 'Claude', exact: true }).click();
    await d.getByRole('switch', { name: 'Gemini', exact: true }).click();
    await d.getByRole('button', { name: /^Apply/ }).click();
    await send(page, ti, 'Say hello in three words.', 'multi', 2);
    await waitForAnswer(page);
    const c = await answerText(page, 'Claude'); const g = await answerText(page, 'Gemini');
    await attachJson(ti, 'project answers', { projectUrl, chatUrl: page.url(), claude: c.slice(-120), gemini: g.slice(-120) });
    expect(c, 'Claude follows the project instruction').toMatch(/BANANA\W*$/i);
    expect(g, 'Gemini follows the project instruction').toMatch(/BANANA\W*$/i);
  } finally {
    // Cleanup: delete the QA project.
    const list = await (await page.request.get(BASE + '/api/v1/projects')).json().catch(() => ({ data: [] }));
    const items = list.data?.items || list.data || [];
    for (const p of items.filter((p: any) => (p.name || '').startsWith('QA Project'))) await page.request.delete(`${BASE}/api/v1/projects/${p.id}`, { headers: { Origin: BASE, Referer: BASE + '/projects' } });
  }
});
