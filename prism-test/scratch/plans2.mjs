import { chromium } from '@playwright/test';
const b = await chromium.launch();
const ctx = await b.newContext({ storageState: 'playwright/.auth/admin.json' });
const p = await ctx.newPage();
for (const plan of ['free', 'Pro']) {
  await p.goto('https://console-st.useprismai.com/packages/free'); if (plan === 'Pro') { await p.waitForTimeout(2000); await p.getByRole('main').getByRole('button', { name: 'Pro', exact: true }).click(); }
  await p.waitForTimeout(3000);
  console.log('== ' + p.url());
  const inputs = await p.getByRole('main').locator('input:not([type=checkbox]):not([type=search])').all();
  for (const x of inputs) {
    const label = await x.evaluate((e) => {
      let n = e;
      for (let i = 0; i < 4 && n; i++) { n = n.parentElement; const t = (n?.innerText || '').trim(); if (t) return t.split('\n')[0]; }
      return '?';
    });
    console.log('  ' + label.slice(0, 50) + ' = ' + (await x.inputValue()));
  }
}
await b.close();
