/**
 * Helpers for tests that send real AI messages (@ai). Every send is logged to
 * reports/ai-usage.jsonl so the report can say how many chats, files, images and searches a run used.
 * Cheapest models (1x): Claude Haiku 5.5, Gemini 3.1 Flash-Lite, DeepSeek-V4.1-Flash, GPT-6 Luna.
 */
import { Page, expect, TestInfo } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { BASE } from './prism';

export type Family = 'ChatGPT' | 'Claude' | 'Gemini' | 'Grok' | 'DeepSeek' | 'Perplexity';
export interface PaneModel { family: Family; variant?: string }
/** The 1x model of each family (the default variant unless named). */
export const CHEAP: Record<string, PaneModel> = {
  haiku: { family: 'Claude', variant: 'Claude Haiku 5.5' },
  flashLite: { family: 'Gemini', variant: 'Gemini 3.1 Flash-Lite' },
  deepseek: { family: 'DeepSeek', variant: 'DeepSeek-V4.1-Flash' },
  luna: { family: 'ChatGPT', variant: 'GPT-6 Luna' },
};
export const GPT54MINI_ID = '01a10b43-8bde-7187-886e-836676108341';

const LOG = path.join(__dirname, '../../reports/ai-usage.jsonl');
export function logAi(ti: TestInfo, kind: 'chat' | 'multi' | 'file' | 'image' | 'search' | 'merge' | 'enhance', detail: string, panes = 1) {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), test: ti.title.split(' ')[0], kind, panes, detail }) + '\n');
}

export async function balance(page: Page): Promise<number> {
  return (await (await page.request.get(BASE + '/api/v1/me/balance')).json()).data.spendable;
}

const picker = (page: Page) => page.getByRole('dialog', { name: 'Choose how Prism answers' });

/**
 * Opens a new chat and sets how it answers:
 *  - [] -> Auto;  [one] -> Single;  [several] -> Multi.
 */
export async function newChat(page: Page, models: PaneModel[]) {
  await page.goto(BASE + '/chat');
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
  await page.getByRole('button', { name: 'Choose Auto, Single or Multi' }).click();
  const d = picker(page);
  await expect(d).toBeVisible();
  await d.getByRole('tab', { name: models.length > 1 ? /Multi/ : /Single/ }).click();
  // Turn everything off first.
  for (const sw of await d.getByRole('switch').all()) if ((await sw.getAttribute('aria-checked')) === 'true') await sw.click();
  for (const m of models) {
    if (m.variant) {
      const v = d.getByRole('button', { name: new RegExp(`^${m.family} variant`) });
      if (!(await v.innerText()).includes(m.variant.replace(/^Claude |^Gemini /, ''))) {
        await v.click();
        await d.getByRole('button', { name: m.variant, exact: true }).click();
      }
    }
    const sw = d.getByRole('switch', { name: m.family, exact: true });
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  }
  if (models.length === 0) await d.getByRole('button', { name: 'Continue with Auto' }).click();
  else await d.getByRole('button', { name: /^Apply/ }).click();
  await expect(d).toBeHidden();
}

export const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' });
export const stopButton = (page: Page) => page.getByRole('button', { name: 'Stop generating' });
export const panes = (page: Page) => page.getByRole('main').getByRole('region').filter({ hasText: /\S/ }).filter({ has: page.locator('img') });

/** Token budget for one @ai run: stop spending once the balance has dropped this much. */
export const AI_BUDGET = Number(process.env.AI_BUDGET || 350_000);
const BUDGET_FILE = path.join(__dirname, '../../reports/ai-budget.json');
export async function checkBudget(page: Page, ti: TestInfo) {
  const now = await balance(page);
  let start = now;
  if (fs.existsSync(BUDGET_FILE)) start = JSON.parse(fs.readFileSync(BUDGET_FILE, 'utf8')).start;
  else fs.writeFileSync(BUDGET_FILE, JSON.stringify({ start, at: new Date().toISOString() }));
  ti.skip(start - now > AI_BUDGET, `AI budget of ${AI_BUDGET} tokens for this run is used up (spent ${start - now}).`);
}

/** Types and sends a message (no wait). */
export async function send(page: Page, ti: TestInfo, text: string, kind: Parameters<typeof logAi>[1] = 'chat', paneCount = 1) {
  await checkBudget(page, ti);
  await composer(page).fill(text);
  await composer(page).press('Enter');
  logAi(ti, kind, text.slice(0, 80), paneCount);
}

/** Waits until no answer is streaming any more. */
export async function waitForAnswer(page: Page, timeout = 120_000) {
  await page.waitForTimeout(1500);
  await expect(stopButton(page)).toBeHidden({ timeout });
  await page.waitForTimeout(1500);
}

/** Text of the last answer in a pane region (the paragraphs after the prompt). */
export async function paneText(page: Page, name: RegExp | string) {
  return (await page.getByRole('main').getByRole('region', { name }).innerText()).trim();
}

/** Restores the user's default new-chat setting (Single, GPT-5.4 mini) changed by the model picker. */
export async function restoreDefaults(page: Page) {
  await page.request.patch(BASE + '/api/v1/me/preferences', {
    data: { newChatMode: 'single', defaultSingleModelId: GPT54MINI_ID },
    headers: { Origin: BASE, Referer: BASE + '/chat' },
  });
}

/** Deletes a chat through the sidebar menu (cleanup); waits out the Undo toast. */
export async function deleteChatByUrl(page: Page, chatUrl: string) {
  const id = chatUrl.split('/chat/')[1];
  if (!id) return;
  const res = await page.request.delete(`${BASE}/api/v1/chats/${id}`, { headers: { Origin: BASE, Referer: BASE + '/chat' } });
  return res.status();
}
