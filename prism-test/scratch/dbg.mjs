import { chromium } from '@playwright/test';
const B = 'https://st-app.useprismai.com';
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/user.json' }); const p = await ctx.newPage();
await p.goto(B + '/avatars'); await p.waitForTimeout(3000);
const cb = p.locator('[role="region"]').filter({ has: p.locator('a[href="/privacy#cookies"]') }); if (await cb.isVisible()) await cb.getByRole('button').last().click();
console.log('cards:', await p.getByRole('main').getByRole('button').evaluateAll(bs => bs.slice(0, 4).map(b => b.outerHTML.slice(0, 200))));
// logout in a separate fresh login
const c2 = await b.newContext(); const q = await c2.newPage();
await q.goto(B + '/login'); await q.locator('input[type=email], input[name=email], input[autocomplete=username]').first().fill(process.env.PRISM_EMAIL); await q.locator('input[type=password]').fill(process.env.PRISM_PASSWORD); await q.locator('main button[type=submit]').first().click(); await q.waitForURL(/chat/);
const cb2 = q.locator('[role="region"]').filter({ has: q.locator('a[href="/privacy#cookies"]') }); if (await cb2.isVisible()) await cb2.getByRole('button').last().click();
await q.getByRole('complementary').getByRole('button').last().click();
await q.getByRole('menuitem', { name: 'Log out' }).click(); await q.waitForTimeout(3000);
console.log('after logout click:', q.url()); console.log((await q.locator('body').ariaSnapshot()).split('\n').filter(l => /dialog|alertdialog|button "(Log|Sign|Cancel)/i.test(l)).join('\n'));
await b.close();
