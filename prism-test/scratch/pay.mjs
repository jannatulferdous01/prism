import { chromium } from '@playwright/test';
const B = 'https://st-app.useprismai.com';
const b = await chromium.launch();
for (const h of [{}, { 'cf-ipcountry': 'GB' }, { 'x-vercel-ip-country': 'GB' }, { 'x-country': 'GB' }, { 'cloudfront-viewer-country': 'GB' }]) {
  const ctx = await b.newContext({ storageState: 'playwright/.auth/user.json', extraHTTPHeaders: h }); const p = await ctx.newPage();
  await p.goto(B + '/packages'); await p.waitForTimeout(3500);
  console.log(JSON.stringify(h), '=>', (await p.getByRole('region', { name: 'Packages' }).getByRole('heading').allInnerTexts()).join(', '), '|', (await p.getByText(/Paid (with|by)/).allInnerTexts()).slice(0, 2).join(' / '), '| current:', await p.getByText(/Current plan/i).count());
  await ctx.close();
}
const ctx = await b.newContext({ storageState: 'playwright/.auth/user.json' }); const p = await ctx.newPage();
await p.goto(B + '/billing'); await p.waitForTimeout(3000);
console.log('billing row html:', (await p.getByRole('table', { name: 'Billing history' }).locator('tbody').innerHTML()).slice(0, 600));
const apis = []; p.on('request', r => { if (/api/.test(r.url())) apis.push(r.method() + ' ' + r.url()); });
await p.goto(B + '/billing/success?payment=DOES-NOT-EXIST');
for (let i = 0; i < 26; i++) { await p.waitForTimeout(6000); const h = await p.getByRole('main').innerText(); if (i % 5 == 0 || /couldn|still waiting/i.test(h)) console.log(i * 6 + 6, 's:', h.replace(/\s+/g, ' ').slice(0, 220)); if (/couldn|still waiting/i.test(h)) break; }
console.log('api calls:', apis.length, [...new Set(apis.map(a => a.replace(/\?.*/, '')))].join(' ; '));
await b.close();
