import { chromium } from '@playwright/test';
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/admin.json' }); const p = await ctx.newPage();
await p.goto('https://console-st.useprismai.com/packages/free'); await p.waitForTimeout(3000);
console.log(await p.getByRole('main').locator('a, [role=tab], button').evaluateAll(es => es.slice(0, 15).map(e => e.tagName + ' ' + (e.getAttribute('href') || e.getAttribute('role') || '') + ' ' + e.innerText.trim().slice(0, 20))));
await b.close();
