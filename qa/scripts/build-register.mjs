/**
 * Merge executed evidence into the master test register.
 *   node qa/scripts/build-register.mjs
 * Reads  qa/plan/register-source.mjs, qa/plan/suite-results.json, qa/plan/defects.json,
 *        qa/reports/api-qa-results.json, qa/reports/ui-qa-results.json
 * Writes qa/reports/test-register.csv and qa/reports/test-register-summary.json
 * A row is Pass/Fail only when evidence exists. Anything else is Not Run / Pending (External).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGISTER, CATEGORIES } from '../plan/register-source.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const P = (...x) => path.resolve(HERE, ...x);
const readJson = (f, dflt) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : dflt);

const results = new Map();
for (const f of ['../reports/api-qa-results.json', '../reports/ui-qa-results.json', '../reports/pagination-api-results.json', '../reports/pagination-ui-results.json', '../reports/pagination-pickers-results.json'])
  for (const r of readJson(P(f), { results: [] }).results) results.set(r.id, r);
const suites = readJson(P('../plan/suite-results.json'), {});
const defects = readJson(P('../plan/defects.json'), []);
const defectsFor = (key) => defects.filter((d) => (d.tests ?? []).includes(key)).map((d) => d.id);

const used = new Set();
const out = REGISTER.map((r) => {
  let status = 'Not Run', evidence = '', actual = '', retest = '';
  if (r.ev === 'X') { status = 'Pending (external)'; actual = 'Requires an external party; not claimed'; }
  else if (typeof r.ev === 'string' && r.ev.startsWith('R:')) {
    const id = r.ev.slice(2); used.add(id); const x = results.get(id);
    if (!x) { status = 'Not Run'; actual = `result ${id} missing — run the script`; }
    else { status = { PASS: 'Pass', FAIL: 'Fail', 'N/A': 'N/A' }[x.status] ?? x.status; actual = x.detail; evidence = `qa/reports/${id.match(/^(RBAC-UI|RBAC-URL|UI-|PERF-UI|RESP|A11Y|)/)?.[0] && /^(RBAC-UI|RBAC-URL|UI-|PERF-UI|RESP|A11Y)/.test(id) ? 'ui' : 'api'}-qa-results.json`; }
  } else if (typeof r.ev === 'string' && r.ev.startsWith('S:')) {
    const s = suites[r.ev.slice(2)];
    if (!s) { status = 'Not Run'; actual = `suite ${r.ev} not recorded`; }
    else { status = s.status; actual = s.summary; evidence = s.evidence; }
  } else { actual = r.auto === 'A-todo' ? 'Automatable — script not written in this pass' : r.auto === 'M' ? 'Manual — not performed in this pass' : 'Not executed in this pass'; }
  const d = defectsFor(r.ev ?? r.id).concat(defectsFor(r.id)).filter((v, i, a) => a.indexOf(v) === i);
  if (d.length) retest = d.map((id) => `${id}: ${defects.find((x) => x.id === id)?.status}`).join('; ');
  const catName = CATEGORIES.find(([n]) => n === r.cat)?.[1] ?? r.cat;
  return { ...r, catName, status, actual, evidence, defects: d.join(' '), retest };
});

const q = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
const header = ['Test ID', 'Category no.', 'Category', 'Module', 'Scenario', 'Expected result', 'Severity', 'Automation', 'Requirement / source', 'Status', 'Actual result', 'Evidence', 'Defects', 'Retest status'];
const csv = [header.map(q).join(',')].concat(out.map((r) => [r.id, r.cat, r.catName, r.mod, r.scenario, r.expected, r.sev, r.auto, r.req, r.status, r.actual, r.evidence, r.defects, r.retest].map(q).join(','))).join('\r\n');
fs.mkdirSync(P('../reports'), { recursive: true });
fs.writeFileSync(P('../reports/test-register.csv'), '﻿' + csv);

const count = (f) => out.filter(f).length;
const byStatus = {}; for (const r of out) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
const thirty = out.filter((r) => r.cat !== 'SEC');
const perCat = CATEGORIES.map(([n, name]) => { const rs = out.filter((r) => r.cat === n); const st = {}; for (const r of rs) st[r.status] = (st[r.status] ?? 0) + 1; return { n, name, planned: rs.length, ...st }; });
const unreferenced = [...results.keys()].filter((id) => !used.has(id));
const summary = { builtAt: new Date().toISOString(), planned: out.length, planned30: thirty.length, executed: count((r) => ['Pass', 'Fail', 'N/A'].includes(r.status)), byStatus, perCat, unreferencedResultIds: unreferenced };
fs.writeFileSync(P('../reports/test-register-summary.json'), JSON.stringify(summary, null, 2));
console.log(`Planned ${summary.planned} (${summary.planned30} in the 30 categories + ${out.length - thirty.length} security). Executed ${summary.executed}.`);
console.log(JSON.stringify(byStatus));
for (const c of perCat) console.log(`  ${String(c.n).padEnd(4)} ${c.name.padEnd(42)} planned ${String(c.planned).padStart(2)}  ${Object.entries(c).filter(([k]) => !['n', 'name', 'planned'].includes(k)).map(([k, v]) => `${k} ${v}`).join(', ')}`);
if (unreferenced.length) console.log('Result ids not in the register (add them): ' + unreferenced.join(', '));
const missingCats = CATEGORIES.filter(([n]) => !out.some((r) => r.cat === n)).map(([n, nm]) => `${n} ${nm}`);
if (missingCats.length) console.log('CATEGORIES WITH NO CASES: ' + missingCats.join(', '));
