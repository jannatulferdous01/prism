import { chromium } from '@playwright/test';
import fs from 'fs';
const B = 'https://st-app.useprismai.com', out = process.argv[2];
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/user.json', viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
const snap = async (n, l = p.locator('body')) => fs.writeFileSync(`${out}/u2_${n}.txt`, p.url() + '\n' + (await l.ariaSnapshot().catch(e => 'ERR ' + e.message)).split('\n').filter(x => !/^\s*- \/url/.test(x)).join('\n'));
await p.goto(B + '/chat'); await p.waitForTimeout(2500);
const cb = p.locator('[role="region"]').filter({ has: p.locator('a[href="/privacy#cookies"]') }); if (await cb.isVisible()) await cb.getByRole('button').last().click();
await p.getByRole('button', { name: 'Choose Auto, Single or Multi' }).click();
const d = p.getByRole('dialog', { name: 'Choose how Prism answers' });
await d.getByRole('tab', { name: /Multi/ }).click(); await p.waitForTimeout(800); await snap('multi', d);
await d.getByRole('button', { name: /^Claude variant/ }).click(); await p.waitForTimeout(800); await snap('variant');
await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
// file chat: open the sidebar chat named qa-check or first chat
await p.goto(B + '/chat'); await p.waitForTimeout(2000);
const first = p.getByRole('complementary').locator('a[href^="/chat/"]').first();
console.log('first chat:', await first.innerText());
await first.click(); await p.waitForTimeout(3000);
const card = p.getByRole('button', { name: /^Open qa-check/ });
if (await card.count()) { await card.first().click(); await p.waitForTimeout(2500); await snap('preview'); await p.keyboard.press('Escape'); }
// chat row menu
await p.getByRole('complementary').locator('a[href^="/chat/"]').first().hover();
const more = p.getByRole('complementary').getByRole('button', { name: /more|options|actions/i }).first();
console.log('more btn:', await more.getAttribute('aria-label').catch(() => 'none'));
await more.click().catch(() => {}); await p.waitForTimeout(800); await snap('chatmenu', p.getByRole('menu').first());
await p.keyboard.press('Escape');
await p.goto(B + '/projects'); await p.waitForTimeout(2500); await snap('projects', p.getByRole('main'));
await p.goto(B + '/studio'); await p.waitForTimeout(3000); await snap('studio', p.getByRole('main'));
await b.close();
