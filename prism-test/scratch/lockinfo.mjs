import { chromium } from '@playwright/test';
const b = await chromium.launch(); const p = await (await b.newContext({ storageState: 'playwright/.auth/admin.json' })).newPage();
await p.goto('https://console-st.useprismai.com/users/01a2356b-9ff0-76db-a100-ee78e1b38d5f'); await p.waitForTimeout(3000);
const t = await p.getByRole('main').innerText(); console.log(p.url()); console.log(t.split('\n').filter(l => /lock|sign|fail|attempt|active|restrict/i.test(l)).slice(0, 15).join('\n'));
await p.getByRole('button', { name: 'Activity', exact: true }).click().catch(() => {}); await p.waitForTimeout(2500);
console.log('--- activity'); console.log((await p.getByRole('main').innerText()).split('\n').filter(l => /lock|sign|fail|attempt|password/i.test(l)).slice(0, 15).join('\n'));
await b.close();
