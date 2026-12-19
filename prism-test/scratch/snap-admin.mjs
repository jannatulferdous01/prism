import { chromium } from '@playwright/test';
import 'dotenv/config';
import fs from 'fs';
const out = process.argv[2]; const A = process.env.PRISM_ADMIN_URL;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.goto(A);
await p.locator('input[type="email"], input[name="email"], input[autocomplete="username"], input[type="text"]').first().fill(process.env.PRISM_ADMIN_EMAIL);
await p.locator('input[type="password"]').fill(process.env.PRISM_ADMIN_PASSWORD);
await p.locator('button[type="submit"]').first().click();
await p.waitForURL(/dashboard/);
await ctx.storageState({ path: out + '/admin-state.json' });
for (const r of ['/users','/costs','/stats','/reports','/models','/packages','/partners','/jobs','/services','/notifications','/avatars','/image-studio','/prompt-lab','/audit','/admins']) {
  await p.goto(A + r); await p.waitForTimeout(3500);
  fs.writeFileSync(out + '/admin' + r.replace(/\//g,'_') + '.txt', p.url() + '\n' + await p.locator('main').ariaSnapshot().catch(e=>'ERR '+e.message));
}
// the test user's detail page
await p.goto(A + '/users'); await p.waitForTimeout(2000);
const s = p.getByRole('main').getByRole('searchbox').or(p.getByRole('main').getByRole('textbox')).first();
await s.fill(process.env.PRISM_EMAIL); await p.waitForTimeout(3000);
await p.getByText(process.env.PRISM_EMAIL).first().click().catch(()=>{}); await p.waitForTimeout(4000);
fs.writeFileSync(out + '/admin_user_detail.txt', p.url() + '\n' + await p.locator('body').ariaSnapshot());
await p.screenshot({ path: out + '/admin_user_detail.png', fullPage: true });
await b.close();
