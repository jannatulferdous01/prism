import { chromium } from '@playwright/test';
const B = 'https://st-app.useprismai.com';
const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
await p.goto(B + '/signup'); await p.waitForTimeout(3000);
console.log(await p.getByRole('main').ariaSnapshot());
await b.close();
