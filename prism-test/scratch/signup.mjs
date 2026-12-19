import { chromium } from '@playwright/test';
const B = 'https://st-app.useprismai.com';
const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
await p.goto(B + '/'); await p.waitForTimeout(3000);
console.log('landing links:', (await p.getByRole('link').allInnerTexts()).slice(0, 15).join(' | '));
for (const u of ['/signup', '/sign-up', '/register', '/login']) { const r = await p.goto(B + u); console.log(u, r.status(), p.url()); }
await p.goto(B + '/login'); await p.waitForTimeout(2000);
console.log(await p.getByRole('main').ariaSnapshot());
await b.close();
