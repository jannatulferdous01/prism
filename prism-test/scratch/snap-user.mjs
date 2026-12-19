import { chromium } from '@playwright/test';
import 'dotenv/config';
import fs from 'fs';
const out = process.argv[2]; const B = process.env.PRISM_BASE_URL;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
const p = await ctx.newPage();
await p.goto(B + '/login');
await p.locator('input[type="email"], input[name="email"], input[autocomplete="username"]').first().fill(process.env.PRISM_EMAIL);
await p.locator('input[type="password"]').fill(process.env.PRISM_PASSWORD);
await p.locator('main button[type="submit"]').first().click();
await p.waitForURL(/chat/);
await p.request.patch(B + '/api/v1/me', { data: { language: 'en' }, headers: { Origin: B, Referer: B + '/chat' } });
await ctx.addCookies([{ name: 'NEXT_LOCALE', value: 'en', url: B }]);
const snap = async (name, loc = p.locator('body')) => fs.writeFileSync(`${out}/u_${name}.txt`, p.url() + '\n' + await loc.ariaSnapshot().catch(e => 'ERR ' + e.message));
for (const r of ['/chat', '/packages', '/billing', '/support', '/support?payment=DOES-NOT-EXIST', '/billing/success?payment=DOES-NOT-EXIST', '/prompt-lab', '/avatars', '/studio', '/projects', '/help']) {
  await p.goto(B + r); await p.waitForTimeout(4000);
  const cb = p.locator('[role="region"]').filter({ has: p.locator('a[href="/privacy#cookies"]') });
  if (await cb.isVisible().catch(() => false)) await cb.getByRole('button').last().click();
  await snap(r.replace(/[\/?=]/g, '_'));
}
// settings dialog sections
await p.goto(B + '/chat'); await p.waitForTimeout(3000);
await p.getByRole('complementary').getByRole('button').last().click();
await snap('accountmenu', p.getByRole('menu'));
await p.getByRole('menuitem').first().click();
const d = p.getByRole('dialog');
const navs = await d.getByRole('navigation').getByRole('button').all();
for (let i = 0; i < navs.length; i++) { await navs[i].click(); await p.waitForTimeout(2500); await snap('settings_' + i, d); }
await b.close();
