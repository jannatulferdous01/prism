import { chromium } from '@playwright/test';
import 'dotenv/config';
import fs from 'fs';
const out = process.argv[2]; const A = process.env.PRISM_ADMIN_URL;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, storageState: out + '/admin-state.json' });
const p = await ctx.newPage();
const snap = async (n) => fs.writeFileSync(`${out}/a2_${n}.txt`, p.url() + '\n' + await p.locator('main').ariaSnapshot());
await p.goto(A + '/costs/token-usage'); await p.waitForTimeout(4000); await snap('tokenusage');
await p.goto(A + '/stats'); await p.waitForTimeout(3000);
for (const t of ['Packages', 'Models & multiplier', 'Features']) { await p.getByRole('button', { name: t, exact: true }).click(); await p.waitForTimeout(3000); await snap('stats_' + t.split(' ')[0]); }
await p.goto(A + '/users/01a2356b-9ff0-76db-a100-ee78e1b38d5f'); await p.waitForTimeout(3000);
await p.getByRole('button', { name: 'Chats', exact: true }).click(); await p.waitForTimeout(3000); await snap('userchats');
await p.goto(A + '/models'); await p.waitForTimeout(3000);
fs.writeFileSync(`${out}/a2_models_buttons.txt`, (await p.getByRole('main').getByRole('button').allInnerTexts()).filter(t=>!/Move|Edit|Test|Switch|default/i.test(t)).join('\n') + '\nLINKS:' + (await p.getByRole('main').getByRole('link').allInnerTexts()).join(' | '));
await b.close();
