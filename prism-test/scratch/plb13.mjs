import { chromium } from '@playwright/test';
const B = 'https://st-app.useprismai.com';
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/user.json' }); const p = await ctx.newPage();
await p.goto(B + '/chat'); await p.waitForTimeout(3000);
const cb = p.locator('[role="region"]').filter({ has: p.locator('a[href="/privacy#cookies"]') }); if (await cb.isVisible()) await cb.getByRole('button').last().click();
const c = p.getByRole('textbox', { name: 'Message' });
await c.fill('my draft'); await p.waitForTimeout(1500);
await p.goto(B + '/prompt-lab'); await p.waitForTimeout(3000);
await p.getByRole('article').first().getByRole('button', { name: 'Use in chat' }).click();
for (const t of [1000, 3000, 6000]) { await p.waitForTimeout(t); console.log(t, p.url(), JSON.stringify((await c.innerText().catch(() => 'n/a')).slice(0, 80)), await p.getByRole('dialog').count()); }
await c.fill('');
await b.close();
