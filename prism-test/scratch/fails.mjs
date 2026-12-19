import fs from 'fs';
const r = JSON.parse(fs.readFileSync(process.argv[2] || 'reports/results.json', 'utf8'));
const walk = s => [...(s.specs || []).flatMap(sp => sp.tests.map(t => ({ title: sp.title, t }))), ...(s.suites || []).flatMap(walk)];
for (const { title, t } of r.suites.flatMap(walk)) {
  const res = t.results.at(-1); if (!res || res.status === 'passed' || res.status === 'skipped') continue;
  if (process.argv[3] && !title.includes(process.argv[3])) continue;
  console.log('\n### ' + title + ' -> ' + res.status + '\n' + (res.error?.message || '').split('\n').slice(0, 4).join('\n').replace(/\x1b\[\d+m/g, ''));
  for (const a of res.attachments.filter(a => a.contentType === 'application/json' && a.body)) console.log('  [' + a.name + '] ' + Buffer.from(a.body, 'base64').toString().replace(/\s+/g, ' ').slice(0, 900));
}
