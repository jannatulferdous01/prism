import { chromium } from '@playwright/test';
import fs from 'fs';
const A = 'https://console-st.useprismai.com', out = process.argv[2];
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/admin.json', viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
await p.goto(A + '/models'); await p.waitForTimeout(3000);
await p.getByRole('link', { name: '+ Add model' }).click(); await p.waitForTimeout(3000);
fs.writeFileSync(out + '/a3_addmodel.txt', p.url() + '\n' + await p.locator('body').ariaSnapshot());
await p.goto(A + '/jobs'); await p.waitForTimeout(3000);
fs.writeFileSync(out + '/a3_jobs.txt', p.url() + '\n' + await p.locator('main').ariaSnapshot());
for (const u of ['/USERS', '/Users', '/users/', '//users', '/%75sers', '/STATS', '/Admin/USERS']) { const r = await (await b.newContext()).newPage(); const resp = await r.goto(A + u).catch(e => null); await r.waitForTimeout(2500); console.log(u, resp?.status(), r.url(), await r.locator('input[type=password]').count()); }
await b.close();
