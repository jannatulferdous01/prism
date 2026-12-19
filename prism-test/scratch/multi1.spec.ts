import { test } from '@playwright/test';
import fs from 'fs';
import { CHEAP, newChat, send, waitForAnswer } from '../tests/helpers/chat';
test.use({ storageState: 'playwright/.auth/user.json' });
test('explore multi', async ({ page }, ti) => {
  const out = process.env.OUT!;
  await page.goto('https://st-app.useprismai.com/chat');
  const cb = page.locator('[role="region"]').filter({ has: page.locator('a[href="/privacy#cookies"]') }); if (await cb.isVisible().catch(() => false)) await cb.getByRole('button').last().click();
  await newChat(page, [CHEAP.haiku, CHEAP.flashLite]);
  await send(page, ti, 'Reply with exactly one word: hi', 'multi', 2);
  await page.waitForTimeout(2000);
  fs.writeFileSync(out + '/m_stream.txt', await page.getByRole('main').ariaSnapshot());
  await waitForAnswer(page);
  fs.writeFileSync(out + '/m_done.txt', page.url() + '\n' + await page.getByRole('main').ariaSnapshot());
  await page.screenshot({ path: out + '/m_done.png' });
});
