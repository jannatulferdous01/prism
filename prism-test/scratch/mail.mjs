import { chromium } from '@playwright/test';
const B = 'https://st-app.useprismai.com';
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/user.json' });
await ctx.addInitScript(() => {
  window.__nav = [];
  const rec = (u) => window.__nav.push(String(u));
  const o = window.open; window.open = (u, ...a) => { rec(u); return null; };
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href^="mailto:"]'); if (a) { rec(a.href); e.preventDefault(); } }, true);
  const ac = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.href.startsWith('mailto:')) { rec(this.href); return; } return ac.call(this); };
  if (window.navigation) window.navigation.addEventListener('navigate', e => { if (e.destination.url.startsWith('mailto:')) { rec(e.destination.url); e.preventDefault?.(); } });
});
const p = await ctx.newPage();
for (const u of ['/support?payment=QA-REF-123', '/support']) {
  await p.goto(B + u); await p.waitForTimeout(2500);
  const cb = p.locator('[role="region"]').filter({ has: p.locator('a[href="/privacy#cookies"]') }); if (await cb.isVisible()) await cb.getByRole('button').last().click();
  await p.getByRole('button', { name: 'Email support' }).click(); await p.waitForTimeout(1500);
  console.log(u, '->', await p.evaluate(() => window.__nav), '| menu:', (await p.getByRole('menu').or(p.getByRole('dialog')).allInnerTexts()).join(' / ').slice(0, 200));
}
await b.close();
const b2 = await chromium.launch(); const c2 = await b2.newContext({ storageState: 'playwright/.auth/user.json' }); const q = await c2.newPage();
await q.goto(B + '/support?payment=QA-REF-123'); await q.waitForTimeout(2500);
const cb = q.locator('[role="region"]').filter({ has: q.locator('a[href="/privacy#cookies"]') }); if (await cb.isVisible()) await cb.getByRole('button').last().click();
await q.getByRole('button', { name: 'Email support' }).click(); await q.waitForTimeout(800);
console.log(await q.getByRole('menu').or(q.getByRole('dialog')).first().evaluate(m => [...m.querySelectorAll('a,button,[role=menuitem]')].map(e => e.tagName + ' ' + (e.getAttribute('href') || '') + ' ' + e.textContent.trim())));
await b2.close();
