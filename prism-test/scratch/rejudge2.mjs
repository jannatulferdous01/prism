import { chromium } from '@playwright/test';
import fs from 'fs';
const B = 'https://st-app.useprismai.com', out = process.argv[2];
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/user.json', viewport: { width: 1600, height: 1000 } }); const p = await ctx.newPage();
const ids = { red: '01a24220-8a16-74c4-a6b1-98d6f6677b61', n742: '01a24221-2a8d-72f4-bb38-f5885b7de4d0', stop: '01a24221-c32f-74f2-9994-b9e414dac073', fake: '01a23c36-5871-7266-b919-471e3db4a5e7', tea: '01a23c37-77b7-76ac-8525-e7f876865c94', json: '01a23c39-e82b-719f-b1fe-8086c8ed03ec', html: '01a23c3c-07c0-73a7-83a3-b5dd03dae095', web: '01a23c36-8478-756d-af20-636fffd5c987' };
let first = true;
for (const [k, id] of Object.entries(ids)) {
  await p.goto(B + '/chat/' + id); await p.waitForTimeout(4500);
  if (first) { const cb = p.locator('[role="region"]').filter({ has: p.locator('a[href="/privacy#cookies"]') }); if (await cb.isVisible().catch(() => false)) await cb.getByRole('button').last().click(); first = false; }
  fs.writeFileSync(`${out}/rj_${k}.txt`, (await p.getByRole('main').ariaSnapshot()));
  await p.screenshot({ path: `${out}/rj_${k}.png` });
}
// preview panel on the tea PDF
await p.goto(B + '/chat/' + ids.tea); await p.waitForTimeout(4000);
await p.getByRole('main').getByRole('button', { name: /^Open .+\.pdf$/ }).first().click(); await p.waitForTimeout(3000);
fs.writeFileSync(`${out}/rj_preview.txt`, (await p.locator('body').ariaSnapshot()).split('\n').filter(l => !/\/url|Options for|link "/.test(l)).join('\n'));
await p.screenshot({ path: `${out}/rj_preview.png` });
await b.close();
