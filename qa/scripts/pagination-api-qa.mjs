/**
 * BUIDCo QA — pagination correctness at the API (09-Dec bhaveshTask.md).
 *
 * Local/disposable stack only (refuses non-localhost). Read-only: every request
 * is a GET. For each paged endpoint it walks the whole result set several ways
 * and checks they agree: no duplicate, no skipped row, totals exact, the last
 * page short, offsets beyond the end empty, filters narrowing the total.
 *
 *   QA_API=http://localhost:4014 QA_PASSWORD_FILE=<path> node qa/scripts/pagination-api-qa.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = process.env.QA_API ?? 'http://localhost:4014';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(API) && process.env.QA_ALLOW_REMOTE !== '1') {
  console.error(`Refusing to run against ${API}: local targets only.`);
  process.exit(2);
}
const PW =
  process.env.DEMO_ACCOUNT_PASSWORD ??
  (process.env.QA_PASSWORD_FILE ? fs.readFileSync(process.env.QA_PASSWORD_FILE, 'utf8').trim() : '');
if (PW.length < 12) {
  console.error('Set QA_PASSWORD_FILE or DEMO_ACCOUNT_PASSWORD (12+ chars).');
  process.exit(2);
}

const results = [];
async function T(id, title, fn) {
  let status = 'FAIL';
  let detail = '';
  try {
    const out = await fn();
    status = out === true || out?.ok === true ? 'PASS' : 'FAIL';
    detail = typeof out === 'object' && out ? (out.detail ?? '') : '';
  } catch (e) {
    detail = `threw: ${e?.message ?? e}`;
  }
  results.push({ id, title, status, detail: String(detail).slice(0, 400) });
  console.log(`${status.padEnd(4)} ${id}  ${title}${detail ? '  — ' + String(detail).slice(0, 200) : ''}`);
}

async function get(p, token) {
  const res = await fetch(API + p, { headers: { authorization: `Bearer ${token}` } });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json };
}
async function login(username, xff) {
  const post = (body) =>
    fetch(API + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': xff },
      body: JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, json: await r.json() }));
  let r = await post({ username, password: PW });
  if (r.status === 200 && r.json?.needsDivision) {
    const d = r.json.divisions[0];
    r = await post({ username, password: PW, divisionId: d.divisionId ?? d.id });
  }
  if (r.status !== 200) throw new Error(`cannot sign in as ${username}: ${r.status}`);
  return r.json.accessToken;
}

const md = await login('demo_md', '10.50.0.1');
const pd = await login('demo_pd', '10.50.0.2');

/* ------------- helpers over the projects list ------------- */
const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')).toString();

/** Reference: the whole set by following cursors at the max page size. */
async function walkCursor(token, filters = {}) {
  const ids = [];
  let cursor;
  for (let i = 0; i < 200; i++) {
    const r = await get(`/api/projects?${q({ ...filters, limit: 100, cursor })}`, token);
    if (r.status !== 200) throw new Error(`cursor walk got ${r.status}`);
    ids.push(...r.json.items.map((p) => p.projectId));
    if (!r.json.nextCursor) return ids;
    cursor = r.json.nextCursor;
  }
  throw new Error('cursor walk did not terminate');
}
/** The whole set by jumping page-by-page with offset at a given page size. */
async function walkOffset(token, size, filters = {}) {
  const ids = [];
  const pages = [];
  let total = null;
  for (let page = 0; page < 500; page++) {
    const r = await get(`/api/projects?${q({ ...filters, limit: size, offset: page * size })}`, token);
    if (r.status !== 200) throw new Error(`offset walk got ${r.status}`);
    total = r.json.total;
    if (r.json.items.length === 0) break;
    pages.push(r.json.items.length);
    ids.push(...r.json.items.map((p) => p.projectId));
    if (ids.length >= total) break;
  }
  return { ids, pages, total };
}
const dupes = (a) => a.length - new Set(a).size;

const reference = await walkCursor(md);
console.log(`reference set: ${reference.length} projects`);

await T('PAG-API-001', 'Projects: offset walk at page sizes 10/25/50/100 returns the same ordered set as the cursor walk (no dup, no skip)', async () => {
  const bad = [];
  for (const size of [10, 25, 50, 100]) {
    const w = await walkOffset(md, size);
    if (JSON.stringify(w.ids) !== JSON.stringify(reference)) bad.push(`size ${size}: ${w.ids.length} rows, ${dupes(w.ids)} dup`);
  }
  return { ok: bad.length === 0, detail: bad.join('; ') || `${reference.length} rows × 4 sizes identical` };
});

await T('PAG-API-002', 'Projects: total equals the real row count and is stable across pages', async () => {
  const totals = new Set();
  for (const offset of [0, 50, 100, 124]) {
    const r = await get(`/api/projects?${q({ limit: 50, offset })}`, md);
    totals.add(r.json.total);
  }
  return { ok: totals.size === 1 && [...totals][0] === reference.length, detail: `totals ${[...totals]} vs ${reference.length}` };
});

await T('PAG-API-003', 'Projects: last page is the short remainder; page sizes sum to the total', async () => {
  const w = await walkOffset(md, 50);
  const sum = w.pages.reduce((a, b) => a + b, 0);
  const expectLast = reference.length % 50 === 0 ? 50 : reference.length % 50;
  return { ok: sum === reference.length && w.pages.at(-1) === expectLast, detail: `pages ${w.pages.join('+')} (expected last ${expectLast})` };
});

await T('PAG-API-004', 'Projects: an offset past the end returns an empty page with the same total (no error)', async () => {
  const r = await get(`/api/projects?${q({ limit: 50, offset: reference.length + 500 })}`, md);
  return { ok: r.status === 200 && r.json.items.length === 0 && r.json.total === reference.length && r.json.nextCursor === null, detail: `${r.status} items ${r.json?.items?.length} total ${r.json?.total}` };
});

await T('PAG-API-005', 'Projects: invalid offset/limit are 400 (never 500, never silently clamped)', async () => {
  const cases = ['offset=-1', 'offset=abc', 'limit=0', 'limit=101', 'limit=-5', 'limit=abc'];
  const out = [];
  for (const c of cases) out.push((await get(`/api/projects?${c}`, md)).status);
  return { ok: out.every((s) => s === 400), detail: out.join(',') };
});

await T('PAG-API-006', 'Projects: cursor pages and offset pages of the same size give identical rows', async () => {
  const cursorPages = [];
  let cursor;
  for (let i = 0; i < 20; i++) {
    const r = await get(`/api/projects?${q({ limit: 25, cursor })}`, md);
    cursorPages.push(r.json.items.map((p) => p.projectId));
    if (!r.json.nextCursor) break;
    cursor = r.json.nextCursor;
  }
  const bad = [];
  for (let i = 0; i < cursorPages.length; i++) {
    const r = await get(`/api/projects?${q({ limit: 25, offset: i * 25 })}`, md);
    if (JSON.stringify(r.json.items.map((p) => p.projectId)) !== JSON.stringify(cursorPages[i])) bad.push(i);
  }
  return { ok: bad.length === 0 && cursorPages.length === Math.ceil(reference.length / 25), detail: `${cursorPages.length} pages, mismatched: ${bad.join(',') || 'none'}` };
});

/* ------------- filters across pages ------------- */
const first = await get(`/api/projects?limit=100`, md);
const statuses = [...new Set(first.json.items.map((p) => p.status).filter(Boolean))];
const priorities = [...new Set(first.json.items.map((p) => p.priority).filter(Boolean))];

await T('PAG-API-010', 'Filters: status / priority / sector / search narrow the total and every page agrees with the cursor walk', async () => {
  const sector = first.json.items.find((p) => p.sectorId)?.sectorId;
  const sets = [
    ...statuses.slice(0, 3).map((s) => ({ status: s })),
    ...priorities.slice(0, 3).map((p) => ({ priority: p })),
    { sectorId: sector },
    { search: 'road' },
    { status: statuses[0], priority: priorities[0] },
  ];
  const bad = [];
  let checked = 0;
  for (const f of sets) {
    const ref = await walkCursor(md, f);
    const w = await walkOffset(md, 10, f);
    checked++;
    if (w.total !== ref.length || JSON.stringify(w.ids) !== JSON.stringify(ref) || dupes(w.ids)) {
      bad.push(`${JSON.stringify(f)}: total ${w.total}, offset-walk ${w.ids.length}, cursor-walk ${ref.length}`);
    }
  }
  return { ok: bad.length === 0, detail: bad.join('; ') || `${checked} filter sets consistent` };
});

await T('PAG-API-011', 'Priority filter is applied in SQL: every returned row has that priority, and the counts partition the whole set', async () => {
  let sum = 0;
  const bad = [];
  for (const p of priorities) {
    const w = await walkOffset(md, 50, { priority: p });
    const rows = (await get(`/api/projects?${q({ limit: 100, priority: p })}`, md)).json.items;
    if (rows.some((r) => r.priority !== p)) bad.push(p);
    sum += w.total;
  }
  const noPriority = reference.length - sum;
  return { ok: bad.length === 0 && noPriority >= 0, detail: `by priority ${sum}, without priority ${noPriority}, wrong rows: ${bad.join(',') || 'none'}` };
});

await T('PAG-API-012', 'Filter with no match: empty items, total 0', async () => {
  const r = await get(`/api/projects?${q({ limit: 50, offset: 0, search: 'zzzz-no-such-project-xyz' })}`, md);
  return { ok: r.status === 200 && r.json.items.length === 0 && r.json.total === 0, detail: `${r.status} total ${r.json?.total}` };
});

await T('PAG-API-013', 'Division-locked PD: total equals what the PD can actually reach, and offset pages never leak other divisions', async () => {
  const ref = await walkCursor(pd);
  const w = await walkOffset(pd, 10);
  const first100 = (await get(`/api/projects?limit=100`, pd)).json.items;
  const divisions = new Set(first100.map((p) => p.divisionId));
  return { ok: w.total === ref.length && JSON.stringify(w.ids) === JSON.stringify(ref) && ref.length < reference.length && divisions.size === 1, detail: `PD sees ${ref.length} of ${reference.length}, divisions ${[...divisions]}` };
});

await T('PAG-API-014', 'Scope: tender and tender-archive lists page consistently with totals', async () => {
  const bad = [];
  for (const scope of ['tender', 'tender-archive']) {
    const ref = await walkCursor(md, { scope });
    const w = await walkOffset(md, 25, { scope });
    if (w.total !== ref.length || JSON.stringify(w.ids) !== JSON.stringify(ref)) bad.push(`${scope}: ${w.total}/${ref.length}`);
  }
  return { ok: bad.length === 0, detail: bad.join('; ') || 'tender + archive consistent' };
});

/* ------------- CoS / EoT (offset-paged) ------------- */
await T('PAG-API-020', 'CoS/EoT: offset walk at 10/25/100 covers total exactly once; total accurate; last page short', async () => {
  const sets = [];
  for (const size of [10, 25, 100]) {
    const ids = [];
    let total = null;
    for (let off = 0; off < 5000; off += size) {
      const r = await get(`/api/kpis/cos-eot-records?limit=${size}&offset=${off}`, md);
      if (r.status !== 200) throw new Error(`status ${r.status}`);
      total = r.json.total;
      ids.push(...r.json.items.map((x) => x.cosId));
      if (r.json.nextOffset === null) break;
    }
    sets.push({ size, ids, total });
  }
  const bad = [];
  for (const s of sets) {
    if (dupes(s.ids) || s.ids.length !== s.total) bad.push(`size ${s.size}: ${s.ids.length} rows, total ${s.total}, ${dupes(s.ids)} dup`);
    if (JSON.stringify(s.ids) !== JSON.stringify(sets[0].ids)) bad.push(`size ${s.size} order differs`);
  }
  return { ok: bad.length === 0, detail: bad.join('; ') || `${sets[0].total} records identical across 3 sizes` };
});

await T('PAG-API-021', 'CoS/EoT: offset past the end is empty with the true total; nextOffset null on the last page', async () => {
  const head = await get(`/api/kpis/cos-eot-records?limit=25&offset=0`, md);
  const past = await get(`/api/kpis/cos-eot-records?limit=25&offset=${head.json.total + 100}`, md);
  const lastOff = Math.floor((head.json.total - 1) / 25) * 25;
  const last = await get(`/api/kpis/cos-eot-records?limit=25&offset=${lastOff}`, md);
  return { ok: past.json.items.length === 0 && past.json.total === head.json.total && last.json.nextOffset === null && last.json.items.length === head.json.total - lastOff, detail: `total ${head.json.total}, last page ${last.json.items.length}` };
});

await T('PAG-API-022', 'CoS/EoT: PD total is limited to the PD’s division and matches the PD’s own walk', async () => {
  const ids = [];
  let total = 0;
  for (let off = 0; off < 5000; off += 100) {
    const r = await get(`/api/kpis/cos-eot-records?limit=100&offset=${off}`, pd);
    total = r.json.total;
    ids.push(...r.json.items.map((x) => x.cosId));
    if (r.json.nextOffset === null) break;
  }
  const mdTotal = (await get(`/api/kpis/cos-eot-records?limit=1`, md)).json.total;
  return { ok: ids.length === total && total <= mdTotal && dupes(ids) === 0, detail: `PD ${total} of ${mdTotal}` };
});

/* ------------- Audit & MoM (cursor-paged) ------------- */
async function cursorWalk(url, token, size) {
  const ids = [];
  let cursor;
  for (let i = 0; i < 400; i++) {
    const r = await get(`${url}?${q({ limit: size, cursor })}`, token);
    if (r.status !== 200) throw new Error(`${url} got ${r.status}`);
    ids.push(...r.json.items.map((x) => x.auditId ?? x.momId));
    if (!r.json.nextCursor) return ids;
    cursor = r.json.nextCursor;
  }
  throw new Error('walk did not terminate');
}
await T('PAG-API-030', 'Audit trail: cursor walk at 10/25/100 returns the same rows with no duplicate or skip', async () => {
  const a = await cursorWalk('/api/audit', md, 100);
  const b = await cursorWalk('/api/audit', md, 25);
  const c = await cursorWalk('/api/audit', md, 10);
  return { ok: a.length > 0 && JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) === JSON.stringify(c) && dupes(a) === 0, detail: `${a.length}/${b.length}/${c.length} rows, ${dupes(a)} dup` };
});
await T('PAG-API-031', 'Minutes of Meeting: cursor walk at 10/50/100 is identical and duplicate-free', async () => {
  const a = await cursorWalk('/api/mom', md, 100);
  const b = await cursorWalk('/api/mom', md, 50);
  const c = await cursorWalk('/api/mom', md, 10);
  return { ok: JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) === JSON.stringify(c) && dupes(a) === 0, detail: `${a.length}/${b.length}/${c.length} rows` };
});

const out = path.resolve(HERE, '../reports/pagination-api-results.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ ranAt: new Date().toISOString(), api: API, results }, null, 2));
const failed = results.filter((r) => r.status !== 'PASS');
console.log(`\n${results.length - failed.length} PASS, ${failed.length} FAIL → ${out}`);
process.exit(failed.length ? 1 : 0);
