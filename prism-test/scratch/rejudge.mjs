import { chromium } from '@playwright/test';
import fs from 'fs';
const B = 'https://st-app.useprismai.com', out = process.argv[2];
const b = await chromium.launch(); const ctx = await b.newContext({ storageState: 'playwright/.auth/user.json', viewport: { width: 1600, height: 1000 } }); const p = await ctx.newPage();
const chats = (await (await p.request.get(B + '/api/v1/chats?limit=60')).json()).data;
const list = chats.items || chats;
console.log(list.slice(0, 40).map(c => c.id + ' | ' + c.title + ' | ' + c.mode).join('\n'));
fs.writeFileSync(out + '/chats.json', JSON.stringify(list, null, 1));
await b.close();
