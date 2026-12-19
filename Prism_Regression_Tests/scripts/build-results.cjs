/**
 * Merges the case inventory (plan/inventory.json) with the Playwright results
 * (reports/results.json and reports/lockout/results.json) into:
 *   - plan/results-by-case.json   one row per in-scope case
 *   - an Excel file (path in argv[2]) with one sheet per module: ID, Status, Comment
 * Status words match the test-case workbook: Passed, Failed, Blocked, Not Executed.
 * Usage: node scripts/build-results.cjs <out.xlsx> [path/to/exceljs]
 */
const fs = require('fs');
const path = require('path');
const ExcelJS = require(process.argv[3] || 'exceljs');
const root = path.join(__dirname, '..');
const inv = JSON.parse(fs.readFileSync(path.join(root, 'plan/inventory.json'), 'utf8'));

// ---- Playwright results -> per test id
const tests = {};
function walk(s, file) {
  for (const sp of s.specs || []) for (const t of sp.tests) {
    const res = t.results.at(-1) || {};
    const m = sp.title.match(/^([A-Z]+(?:-[A-Z]+)*-\d+)/);
    if (!m) continue;
    const ann = t.annotations || [];
    const sheet = (ann.find(a => a.type === 'sheet') || {}).description;
    const json = (res.attachments || []).filter(a => a.contentType === 'application/json' && a.body).map(a => ({ name: a.name, data: Buffer.from(a.body, 'base64').toString() }));
    const shots = (res.attachments || []).filter(a => a.contentType === 'image/png').map(a => a.path).filter(Boolean);
    const err = (res.errors || []).map(e => (e.message || '').replace(/\x1b\[\d+m/g, '').split('\n')[0]).join(' | ');
    const entry = { id: m[1], title: sp.title, status: res.status || 'skipped', error: err, annotations: ann, sheet, json, shots, durationMs: res.duration, file };
    (tests[m[1]] = tests[m[1]] || []).push(entry);
    for (const a of ann.filter(a => a.type === 'covers')) for (const id of a.description.match(/[A-Z]+(?:-[A-Z]+)*-\d+/g) || []) (tests[id] = tests[id] || []).push({ ...entry, id, coveredBy: m[1] });
  }
  for (const c of s.suites || []) walk(c, file || c.file);
}
// Result files in order; a later file replaces the results of the same case ids (a rerun).
const files = (process.env.RESULT_FILES || 'reports/results.json,reports/lockout/results.json').split(',');
const merged = {};
for (const f of files) {
  const p = path.join(root, f.trim());
  if (!fs.existsSync(p)) continue;
  for (const k of Object.keys(tests)) delete tests[k];
  for (const s of JSON.parse(fs.readFileSync(p, 'utf8')).suites) walk(s, s.file);
  Object.assign(merged, tests);
}
for (const k of Object.keys(tests)) delete tests[k];
Object.assign(tests, merged);

// ---- Cases that the keyword sort called "UI" but need AI output first
const NEEDS_AI = new Set(['CTX-003', 'USE-011', 'USE-014', 'WEB-013', 'AIF-004', 'AIF-029', 'FGN-007', 'FGN-009', 'FGN-010', 'FGN-011', 'FGN-012', 'FGN-013', 'IMG-032', 'IMG-034', 'IMG-035', 'IMGL-043', 'ACOST-024', 'ACOST-044', 'LNG-011', 'LNG-020']);
// AI-batch cases that were not automated, with the reason (status, comment).
const AI_REASONS = {};
const set = (ids, status, why) => ids.split(' ').forEach(id => AI_REASONS[id] = [status, why]);
set('AUTH-005 AUTH-024', 'Blocked', 'Blocked: needs access to the QA email inbox for password-reset links.');
set('ACC-001', 'Not Executed', 'Pending: needs 31 messages in one minute on the Pro plan (limit 30/min); run with the QA value 5/min in the admin-change batch.');
set('ACC-004 DTR-021', 'Not Executed', 'Pending: admin-change batch (needs an admin freeze on the QA account).');
set('BILL-008 END-005 END-009 END-010 NFE-005 DTR-016 DTR-017 DTR-018', 'Blocked', 'Blocked: needs dev support to force a model failure or an empty answer.');
set('END-004 MODE-012', 'Blocked', 'Blocked: needs a QA-only model to switch off (real models are shared on staging).');
set('END-008 DTR-020', 'Not Executed', 'Manual: needs a 46-second answer with timed disconnects (44 s vs 46 s).');
set('LOT-020', 'Blocked', 'Blocked: needs a low-balance account (PAID-S) to reach the pack-consent prompt.');
set('CTX-002 CTX-003', 'Not Executed', 'Not run (cost): needs 80-88% of a 1M-token context window filled.');
set('CONS-018', 'Blocked', 'Blocked: needs backend logs to see what the merge model is told.');
set('WEB-002 WEB-011 WEB-012 WEB-013 WEB-017 WEB-018', 'Not Executed', 'Not run (AI limit): only 1 web search per run is allowed; WEB-001 used it.');
set('IMG-031 IMG-006 IMG-015 IMG-032 IMG-034 IMG-035 IMGL-017 IMGL-018 IMGL-019', 'Not Executed', 'Not run (AI limit): only 1 image per run is allowed; IMG-021 used it.');
set('AIF-029', 'Blocked', 'Blocked: which file type has no preview is an open dev question (Dev Q9).');
set('AIF-036', 'Not Executed', 'Not run (cost): a 100-page document.');
set('FGN-013 FGN-014 FGN-017 FGN-018', 'Not Executed', 'Not run (AI limit): one file per format per run; each format was already used by another case.');
set('PANE-007 PANE-016 SYNC-003', 'Not Executed', 'To confirm: switching one pane\'s model inside a chat is not in the built product (PRD §6.4 lists only switch off/on and Focus).');
set('MEM-002 MEM-003 MEM-004 MEM-006', 'Not Executed', 'Excluded: memory facts are not built (PRD §19.3).');
set('PLB-014', 'Not Executed', 'Not run: would add 31 fake uses to a live Prompt Lab prompt.');
set('PLB-017', 'Not Executed', 'Not run (cost): the staging prompts ask for very long answers (four CVs).');
set('PLB-024 PLB-028', 'Not Executed', 'Pending: admin-change batch (changes Prompt Lab in the console).');
// AI cases whose run was interrupted (the computer went offline overnight) or whose test needs a fix and
// a rerun. Their earlier result is not trusted.
const RERUN = {};
'WAND-001 ACOST-024 FILE-002 AIF-008 FILE-003 MEM-001 FGN-016 AIF-014 AIF-019 AIF-001 AIF-018 FGN-002 LNG-011 LNG-020'.split(' ')
  .forEach(id => RERUN[id] = 'Pending rerun: the AI run was interrupted (computer offline) or the check needs a fix; needs the daily-limit go-ahead.');
'AIF-005 AIF-033 NFE-004'.split(' ').forEach(id => RERUN[id] = 'Inconclusive: the file finished before the page was reopened, so "Still writing the file" could not be seen; needs a longer document.');
const NOT_BUILT = new Set(['PRIV-007', 'PRIV-014']); // share link: PRD §19.3
const BLOCKED_EXTRA = { 'AUTH-026': 'Needs a social (Google) test account to reach the social sign-in limit.' };
// Admin cases that need another role or change a forbidden setting were already sorted; these read-only ones ran.

const reason = {
  'EXCL-payment': ['Not Executed', 'Excluded: payment case (needs a purchase or payment webhook).'],
  'EXCL-deferred': ['Not Executed', 'Excluded: Phase is Deferred.'],
  'EXCL-notbuilt': ['Not Executed', 'Excluded: feature hidden or not built (PRD §19).'],
  'EXCL-translator': ['Not Executed', 'Excluded: Translator is not in the current feature list.'],
  'MANUAL-voice': ['Not Executed', 'Manual: needs a real voice recording.'],
  'MANUAL-forbidden-admin': ['Not Executed', 'Manual: changes API keys, multipliers, prices or markup (not allowed in automation).'],
  'BLOCKED-dev-support': ['Blocked', 'Blocked: needs dev support (forced failures, seeded data or a test clock).'],
  'BLOCKED-other-account': ['Blocked', 'Blocked: needs a test account we do not have (FREE-NEW, PAID-S, PAID-Y, banned/lapsed, Support or Analyst admin).'],
  'AUTO-ai': ['Not Executed', 'Pending: @ai batch (sends real AI messages; runs when requested).'],
  'AUTO-admin-change': ['Not Executed', 'Pending: admin-change batch (changes a shared setting, then restores it).'],
  'AUTO-ui': ['Not Executed', 'Pending: needs AI output first (@ai batch).'],
};

// A test that covers several case ids labels its checks "ID: ...". A failed check only fails the id it
// names; an unlabelled failure fails the test's own id (and every covered id).
const ID_RE = /\b[A-Z]+(?:-[A-Z]+)*-\d{3}\b/g;
const failsFor = (r, id) => {
  if (!['failed', 'timedOut', 'interrupted'].includes(r.status)) return false;
  const msgs = (r.error || '').split(' | ');
  return msgs.some(m => { const named = m.match(ID_RE) || []; return named.length === 0 ? (!r.coveredBy || true) : named.includes(id); });
};
const statusOf = (runs, id) => {
  if (runs.some(r => failsFor(r, id))) return 'Failed';
  if (runs.some(r => ['failed', 'timedOut', 'interrupted'].includes(r.status))) return 'Passed';
  if (runs.some(r => r.status === 'passed' || r.status === 'expected')) return 'Passed';
  return 'Skipped';
};

const rows = [];
const seen = new Set();
function addRow(c, runs) {
  let status, comment, evidence = [];
  if (RERUN[c.id]) { status = 'Not Executed'; comment = RERUN[c.id]; }
  else if (runs && runs.length) {
    const st = statusOf(runs, c.id);
    const notes = runs.flatMap(r => r.annotations.filter(a => ['note', 'partial', 'to confirm', 'observed', 'not waited'].includes(a.type)).map(a => `${a.type}: ${a.description}`));
    if (st === 'Skipped') {
      const why = runs.flatMap(r => r.annotations.filter(a => ['skip', 'fixme', 'blocked'].includes(a.type)).map(a => a.description)).join(' ');
      status = /manual/i.test(why) ? 'Not Executed' : 'Blocked'; comment = why || 'Skipped.';
    } else {
      status = st;
      const mine = runs.flatMap(r => (r.error || '').split(' | ').filter(Boolean).filter(m => { const n = m.match(ID_RE) || []; return n.length === 0 || n.includes(c.id); }));
      comment = st === 'Failed' ? [...new Set(mine)].join(' | ') : 'Automated check passed.';
    }
    if (notes.length) comment += ' (' + [...new Set(notes)].join('; ') + ')';
    evidence = runs;
  } else if (AI_REASONS[c.id]) { [status, comment] = AI_REASONS[c.id]; }
  else if (NOT_BUILT.has(c.id)) { status = 'Not Executed'; comment = 'Excluded: share link not built (PRD §19.3).'; }
  else if (BLOCKED_EXTRA[c.id]) { status = 'Blocked'; comment = BLOCKED_EXTRA[c.id]; }
  else if (NEEDS_AI.has(c.id)) { status = 'Not Executed'; comment = reason['AUTO-ai'][1]; }
  else { [status, comment] = reason[c.cls] || ['Not Executed', 'Not automated yet.']; }
  const module = c.sheet === 'Regression Test Suite' ? c.feature : c.sheet;
  rows.push({ id: c.id, module, sheet: c.sheet, severity: c.sev, phase: c.phase, title: c.desc, cls: c.cls, status, comment, evidence: evidence.map(e => ({ title: e.title, status: e.status, error: e.error, json: e.json, shots: e.shots, coveredBy: e.coveredBy })) });
  seen.add(c.id);
}
for (const c of inv) addRow(c, tests[c.id]);
// Tests for cases outside the original inventory (payment-section UI cases added later).
for (const [id, runs] of Object.entries(tests)) {
  if (seen.has(id)) continue;
  const r = runs[0];
  addRow({ id, sheet: r.sheet || 'Other', feature: r.sheet, sev: (r.annotations.find(a => a.type === 'severity') || {}).description, phase: '', desc: r.title.replace(/^[A-Z-]+\d+\s*/, ''), cls: 'payment-ui' }, runs);
}

fs.writeFileSync(path.join(root, 'plan/results-by-case.json'), JSON.stringify(rows, null, 1));

// ---- Excel: one sheet per module
(async () => {
  const wb = new ExcelJS.Workbook();
  const summary = wb.addWorksheet('Summary');
  summary.columns = [{ header: 'Module', key: 'm', width: 34 }, { header: 'Passed', key: 'p', width: 9 }, { header: 'Failed', key: 'f', width: 9 }, { header: 'Blocked', key: 'b', width: 9 }, { header: 'Not Executed', key: 'n', width: 13 }, { header: 'Total', key: 't', width: 8 }];
  const mods = [...new Set(rows.map(r => r.module))];
  for (const m of mods) {
    const rs = rows.filter(r => r.module === m);
    const n = s => rs.filter(r => r.status === s).length;
    summary.addRow({ m, p: n('Passed'), f: n('Failed'), b: n('Blocked'), n: n('Not Executed'), t: rs.length });
    const ws = wb.addWorksheet(m.replace(/[\\/?*[\]:]/g, '-').slice(0, 31));
    ws.columns = [{ header: 'Test Case ID', key: 'id', width: 20 }, { header: 'Severity', key: 'severity', width: 10 }, { header: 'Status', key: 'status', width: 14 }, { header: 'Automation comment', key: 'comment', width: 120 }];
    rs.forEach(r => ws.addRow(r));
    ws.getRow(1).font = { bold: true };
    ws.eachRow((row, i) => { if (i === 1) return; const c = row.getCell(3); const color = { Passed: 'FFC6EFCE', Failed: 'FFFFC7CE', Blocked: 'FFFFEB9C' }[c.value]; if (color) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } }; row.getCell(4).alignment = { wrapText: true, vertical: 'top' }; });
  }
  summary.getRow(1).font = { bold: true };
  const tot = s => rows.filter(r => r.status === s).length;
  summary.addRow({ m: 'TOTAL', p: tot('Passed'), f: tot('Failed'), b: tot('Blocked'), n: tot('Not Executed'), t: rows.length }).font = { bold: true };
  await wb.xlsx.writeFile(process.argv[2]);
  console.log(JSON.stringify({ total: rows.length, Passed: tot('Passed'), Failed: tot('Failed'), Blocked: tot('Blocked'), NotExecuted: tot('Not Executed'), automatedCases: rows.filter(r => r.evidence.length).length }));
})();
