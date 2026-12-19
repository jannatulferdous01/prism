import { chromium } from '@playwright/test';
const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
await p.goto('https://st-app.useprismai.com/login');
await p.getByRole('textbox', { name: 'Email' }).fill(process.env.PRISM_EMAIL);
await p.getByRole('textbox', { name: 'Password' }).fill(process.env.PRISM_PASSWORD);
await p.getByRole('button', { name: 'Sign in' }).click(); await p.waitForTimeout(6000);
console.log(new Date().toISOString(), p.url(), (await p.getByRole('alert').allInnerTexts()).join(' '));
await b.close();
