/**
 * Sign-in lockout (sheet "Sign-up and Sign-in"). These cases LOCK the QA account's sign-in for a
 * while, so they run in a separate, final pass:  node scripts/run-regression.mjs
 * (or: RUN_LOCKOUT=1 npx playwright test). Already signed-in sessions keep working during the lock.
 */
import { test, expect } from '../fixtures';
import { Page, Browser } from '@playwright/test';
import { autoAcceptCookies, attachJson, attachShot, BASE } from '../helpers/prism';

const sev = (s: string) => ({ type: 'severity', description: s });
const sheet = { type: 'sheet', description: 'Sign-up and Sign-in' };
const EMPTY = { cookies: [], origins: [] };

test.describe.configure({ mode: 'serial' });

/** One sign-in attempt in a clean browser. Returns where it ended and the message shown. */
async function attempt(browser: Browser, password: string) {
  const ctx = await browser.newContext({ storageState: EMPTY });
  const page = await ctx.newPage();
  await autoAcceptCookies(page);
  await page.goto(BASE + '/login');
  await page.getByRole('textbox', { name: 'Email' }).fill(process.env.PRISM_EMAIL!);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await Promise.race([page.waitForURL(/\/chat/, { timeout: 15_000 }), page.getByRole('alert').filter({ hasText: /\w/ }).first().waitFor({ timeout: 15_000 })]).catch(() => {});
  await page.waitForTimeout(800);
  const message = (await page.getByRole('alert').allInnerTexts()).join(' ').trim();
  const signedIn = /\/chat/.test(page.url());
  return { ctx, page, signedIn, message };
}

/** Seconds left in a message like "Try again in 14 minutes" or "in 59 s". */
function secondsLeft(msg: string) {
  const m = msg.match(/(\d+)\s*(h|hour|min|minute|m\b|s\b|sec|second)/i);
  if (!m) return NaN;
  const n = Number(m[1]); const u = m[2].toLowerCase();
  return u.startsWith('h') ? n * 3600 : u.startsWith('m') ? n * 60 : n;
}

const WRONG = 'Wrong-Pass-123!';

test('AUTH-019 (part 1) 4 wrong passwords do not lock sign-in', { annotation: [sev('High'), sheet] }, async ({ browser }, ti) => {
  const tries: string[] = [];
  for (let i = 1; i <= 4; i++) { const r = await attempt(browser, WRONG); tries.push(r.message); expect(r.signedIn).toBeFalsy(); await r.ctx.close(); }
  const ok = await attempt(browser, process.env.PRISM_PASSWORD!);
  await attachJson(ti, 'attempts', { wrongMessages: tries, correctAfter4: ok.signedIn, message: ok.message });
  expect(ok.signedIn, 'the correct password still works after 4 wrong ones').toBeTruthy();
  await ok.ctx.close();
});

test('AUTH-010 5 wrong passwords lock sign-in temporarily and show the time left (with AUTH-019 part 2)', { annotation: [sev('High'), sheet,
  { type: 'covers', description: 'AUTH-019 part 2: refused just before the lock ends, accepted just after' }] }, async ({ browser }, ti) => {
  test.setTimeout(25 * 60_000);
  const msgs: string[] = [];
  for (let i = 1; i <= 5; i++) { const r = await attempt(browser, WRONG); msgs.push(r.message); await r.ctx.close(); }
  const locked = await attempt(browser, process.env.PRISM_PASSWORD!);
  await attachShot(locked.page, ti, 'correct password while locked');
  const left = secondsLeft(locked.message || msgs[4]);
  const lockedAt = Date.now();
  await attachJson(ti, 'lock', { wrongMessages: msgs, correctWhileLocked: { signedIn: locked.signedIn, message: locked.message }, secondsLeft: left });
  await locked.ctx.close();
  expect(locked.signedIn, 'the correct password is refused during the lock').toBeFalsy();
  expect(locked.message + msgs[4], 'the lock message shows the time left').toMatch(/\d+\s*(h|hour|min|minute|m\b|s\b|sec|second)/i);
  if (!(left > 0) || left > 20 * 60) { ti.annotations.push({ type: 'not waited', description: `Lock of ${left}s is too long to wait for in the run; end of lock checked manually.` }); return; }
  // AUTH-019 part 2: just before the end -> refused; just after -> accepted.
  const end = lockedAt + left * 1000;
  if (left > 60) {
    await new Promise(r => setTimeout(r, Math.max(0, end - Date.now() - 30_000)));
    const before = await attempt(browser, process.env.PRISM_PASSWORD!);
    ti.annotations.push({ type: 'just before end', description: `signedIn=${before.signedIn} ${before.message}` });
    expect(before.signedIn, 'still refused 30 s before the lock ends').toBeFalsy();
    await before.ctx.close();
  }
  await new Promise(r => setTimeout(r, Math.max(0, end - Date.now() + 30_000)));
  const after = await attempt(browser, process.env.PRISM_PASSWORD!);
  await attachJson(ti, 'after the lock', { signedIn: after.signedIn, message: after.message });
  expect(after.signedIn, 'the correct password works once the lock has ended').toBeTruthy();
  await after.ctx.close();
});
