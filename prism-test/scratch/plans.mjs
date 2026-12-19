import { chromium } from '@playwright/test';
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/admin.json' }); const p = await ctx.newPage();
await p.goto('https://console-st.useprismai.com/packages'); await p.waitForTimeout(2000);
await p.getByRole('link', { name: 'Plans', exact: true }).click(); await p.waitForTimeout(3000);
const t = await p.getByRole('main').innerText(); console.log(p.url()); console.log(t.slice(0, 2500));
await b.close();
