/**
 * BUIDCo QA — load / stress / short-soak runner (autocannon, already a backend devDependency).
 *
 * LOCAL stack only. Never point this at the deployed server: refuses anything but
 * localhost. Run with high login limits on the scratch API (LOGIN_RATE_LIMIT_PER_IP /
 * _PER_USER) because it signs in once per role. Results: qa/reports/load-qa-results.json
 *
 *   cd backend && QA_PASSWORD_FILE=... QA_API_PID=<pid of the API> node ../qa/scripts/load-qa.mjs [soakSeconds]
 *
 * Mix per stage mirrors the role model: mostly viewers/officers reading dashboards,
 * some project lists, a few admin reads. Reads only — no writes during load.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// autocannon is a backend devDependency; resolve it from there, not from qa/.
const autocannon = createRequire(path.resolve(HERE, '../../backend/package.json'))('autocannon');
const API = process.env.QA_API ?? 'http://localhost:4014';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(API)) { console.error('Local targets only.'); process.exit(2); }
const PW = (process.env.DEMO_ACCOUNT_PASSWORD ?? fs.readFileSync(process.env.QA_PASSWORD_FILE, 'utf8')).trim();
const PID = process.env.QA_API_PID ? Number(process.env.QA_API_PID) : null;
const SOAK = Number(process.argv[2] ?? 0);

async function login(username) {
  const post = (body) => fetch(API + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.55.0.' + Math.floor(Math.random() * 200) }, body: JSON.stringify(body) });
  let j = await (await post({ username, password: PW })).json();
  if (j.needsDivision) j = await (await post({ username, password: PW, divisionId: j.divisions[0].divisionId ?? j.divisions[0].id })).json();
  return j.accessToken;
}
const tok = { MD: await login('demo_md'), Admin: await login('demo_admin'), PD: await login('demo_pd'), Viewer: await login('demo_viewer') };

const procStats = () => {
  if (!PID) return null;
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', `$p=Get-Process -Id ${PID}; "$([math]::Round($p.WorkingSet64/1MB)) $([math]::Round($p.CPU,1))"`]).toString().trim().split(' ');
    return { rssMb: Number(out[0]), cpuSec: Number(out[1]) };
  } catch { return null; }
};

const MIX = [
  { method: 'GET', path: '/api/kpis/overview', token: 'Viewer', weight: 4 },
  { method: 'GET', path: '/api/kpis/scheme-summary', token: 'MD', weight: 2 },
  { method: 'GET', path: '/api/kpis/division-summary', token: 'MD', weight: 1 },
  { method: 'GET', path: '/api/projects?limit=25', token: 'PD', weight: 3 },
  { method: 'GET', path: '/api/projects?limit=100&search=sewer', token: 'Admin', weight: 1 },
  { method: 'GET', path: '/api/funds-uc', token: 'Admin', weight: 1 },
  { method: 'GET', path: '/api/audit?limit=25', token: 'MD', weight: 1 },
];
const requests = MIX.flatMap((m) => Array(m.weight).fill({ method: m.method, path: m.path, headers: { authorization: `Bearer ${tok[m.token]}` } }));

function run(connections, duration) {
  return new Promise((resolve) => {
    const inst = autocannon({ url: API, connections, duration, requests, timeout: 30 });
    inst.on('done', (r) => resolve(r));
  });
}
const row = (label, r, before, after) => ({
  stage: label, connections: r.connections, durationS: r.duration,
  rps: Math.round(r.requests.average), p50: r.latency.p50, p90: r.latency.p90, p97_5: r.latency.p97_5, p99: r.latency.p99, max: r.latency.max,
  total: r.requests.total, non2xx: r.non2xx, errors: r.errors, timeouts: r.timeouts,
  api: after ? { rssMb: after.rssMb, cpuSec: +(after.cpuSec - (before?.cpuSec ?? 0)).toFixed(1) } : null,
});

const out = { ranAt: new Date().toISOString(), target: API, host: { cpus: os.cpus().length, totalMemGb: Math.round(os.totalmem() / 2 ** 30) }, stages: [], soak: null };
console.log(`Load (read mix, ${requests.length}-slot rotation) against ${API}`);
for (const [label, conns, secs] of [['load-10', 10, 20], ['load-25', 25, 20], ['load-50', 50, 20], ['load-100', 100, 20], ['stress-200', 200, 20], ['stress-400', 400, 20]]) {
  const before = procStats(); const r = await run(conns, secs); const after = procStats();
  const x = row(label, r, before, after); out.stages.push(x);
  console.log(`${label.padEnd(11)} ${String(x.rps).padStart(5)} rps  p50 ${x.p50} p97.5 ${x.p97_5} p99 ${x.p99} max ${x.max} ms  non2xx ${x.non2xx} err ${x.errors} timeouts ${x.timeouts}  api rss ${x.api?.rssMb ?? '?'} MB`);
}
// recovery: after the stress stages, the light load should look like it did before
{ const r = await run(10, 10); const x = row('recovery-10', r, null, procStats()); out.stages.push(x); console.log(`recovery-10 ${x.rps} rps  p50 ${x.p50} p99 ${x.p99} non2xx ${x.non2xx}`); }

if (SOAK > 0) {
  const samples = []; const t0 = Date.now();
  console.log(`Soak: 25 connections for ${SOAK}s, sampling every 15s`);
  const inst = autocannon({ url: API, connections: 25, duration: SOAK, requests, timeout: 30 });
  const timer = setInterval(() => { const p = procStats(); if (p) samples.push({ t: Math.round((Date.now() - t0) / 1000), ...p }); }, 15000);
  const r = await new Promise((res) => inst.on('done', res)); clearInterval(timer);
  out.soak = { seconds: SOAK, rps: Math.round(r.requests.average), p50: r.latency.p50, p99: r.latency.p99, non2xx: r.non2xx, errors: r.errors, timeouts: r.timeouts, memorySamples: samples };
  console.log(`soak ${SOAK}s: ${out.soak.rps} rps p99 ${out.soak.p99} errors ${out.soak.errors + out.soak.timeouts + out.soak.non2xx}; rss ${samples[0]?.rssMb}→${samples.at(-1)?.rssMb} MB`);
}
fs.mkdirSync(path.resolve(HERE, '../reports'), { recursive: true });
fs.writeFileSync(path.resolve(HERE, '../reports/load-qa-results.json'), JSON.stringify(out, null, 2));
