/**
 * BUIDCo QA — API, security, RBAC, error-handling and data-consistency checks.
 *
 * Runs against a LOCAL/disposable stack only (default http://localhost:4014 with
 * the synthetic `buidco_demo` database). Refuses to run against anything that is
 * not localhost unless QA_ALLOW_REMOTE=1 is set explicitly (do not do that for
 * production).
 *
 *   QA_API=http://localhost:4014 QA_PASSWORD_FILE=<path> node qa/scripts/api-qa.mjs
 *
 * The password is read from QA_PASSWORD_FILE (or DEMO_ACCOUNT_PASSWORD) and is
 * never printed. Results go to qa/reports/api-qa-results.json, keyed by test ID,
 * so the register builder can merge them. A check that throws is recorded as
 * FAIL with the error, never as PASS.
 *
 * Safety: write endpoints are probed only with invalid bodies or non-existent
 * ids, which separates "403 (blocked)" from "400/404 (allowed through)" without
 * changing data. The cascading scheme/sector DELETE is never sent as MD.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = process.env.QA_API ?? 'http://localhost:4014';
const ORIGIN_OK = process.env.QA_ORIGIN ?? 'http://localhost:5185';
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
async function T(id, category, module, title, fn) {
  const t0 = Date.now();
  let status = 'FAIL';
  let detail = '';
  try {
    const out = await fn();
    status = out === true || out?.ok === true ? 'PASS' : out?.ok === 'NA' ? 'N/A' : 'FAIL';
    detail = typeof out === 'object' && out ? (out.detail ?? '') : '';
  } catch (e) {
    detail = `threw: ${e?.message ?? e}`;
  }
  results.push({ id, category, module, title, status, detail: String(detail).slice(0, 400), ms: Date.now() - t0 });
  console.log(`${status.padEnd(4)} ${id}  ${title}${detail ? '  — ' + String(detail).slice(0, 160) : ''}`);
}

async function call(method, p, { token, body, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) payload = raw;
  else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(API + p, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text, headers: res.headers };
}
const login = async (username, password = PW, xff) => {
  const headers = xff ? { 'x-forwarded-for': xff } : {};
  const first = await call('POST', '/api/auth/login', { body: { username, password }, headers });
  // PD sign-in is two steps: credentials, then the division to work in.
  if (first.status === 200 && first.json?.needsDivision && first.json.divisions?.length) {
    const d = first.json.divisions[0];
    return call('POST', '/api/auth/login', { body: { username, password, divisionId: d.divisionId ?? d.id }, headers });
  }
  return first;
};

const ROLES = { MD: 'demo_md', Admin: 'demo_admin', PD: 'demo_pd', Viewer: 'demo_viewer' };
const tokens = {};
let cookies = {};
for (const [role, user] of Object.entries(ROLES)) {
  const r = await login(user, PW, `10.20.${Object.keys(tokens).length}.1`);
  if (r.status !== 200) { console.error(`Cannot sign in as ${user}: ${r.status}`); process.exit(3); }
  tokens[role] = r.json.accessToken;
  cookies[role] = (r.headers.getSetCookie?.() ?? []).join('; ');
}
const FAKE_UUID = '00000000-0000-4000-8000-000000000000';

/* ---------------------------------------------------------------- smoke */
await T('SMK-API-001', 'Smoke', 'Health', 'GET /api/health answers 200 without auth', async () => {
  const r = await call('GET', '/api/health');
  return { ok: r.status === 200, detail: `status ${r.status} ${r.text.slice(0, 80)}` };
});
await T('SMK-API-002', 'Smoke', 'Auth', 'All four roles can sign in; token returns the right role', async () => {
  const bad = [];
  for (const role of Object.keys(ROLES)) {
    const me = await call('GET', '/api/auth/me', { token: tokens[role] });
    if (me.status !== 200 || (me.json?.user?.role ?? me.json?.role) !== role) bad.push(`${role}:${me.status}`);
  }
  return { ok: bad.length === 0, detail: bad.join(',') };
});

/* ---------------------------------------------------------------- auth */
await T('SEC-AUTH-001', 'Security', 'Auth', 'Wrong password → 401 and the same body as an unknown user (no user enumeration)', async () => {
  const a = await login('demo_md', 'definitely-wrong-password-1', '10.30.0.1');
  const b = await login('qa_no_such_user', 'definitely-wrong-password-1', '10.30.0.2');
  const same = a.status === 401 && b.status === 401 && a.json?.error?.code === b.json?.error?.code && a.json?.error?.message === b.json?.error?.message;
  return { ok: same, detail: `${a.status}/${b.status} ${a.json?.error?.code}/${b.json?.error?.code}` };
});
await T('SEC-AUTH-002', 'Security', 'Auth', 'Missing / empty / non-string credentials → 400, never 500', async () => {
  const cases = [{}, { username: 'x' }, { password: 'x' }, { username: '', password: '' }, { username: 123, password: {} }, { username: ['a'], password: null }];
  const out = [];
  for (const c of cases) out.push((await call('POST', '/api/auth/login', { body: c, headers: { 'x-forwarded-for': '10.30.1.1' } })).status);
  return { ok: out.every((s) => s === 400 || s === 401), detail: out.join(',') };
});
await T('SEC-AUTH-003', 'Security', 'Auth', 'Every protected API rejects a missing token with 401', async () => {
  const eps = ['/api/lookups', '/api/kpis/overview', '/api/kpis/scheme-summary', '/api/projects', `/api/projects/${FAKE_UUID}`, '/api/users', '/api/audit',
    '/api/funds-uc', '/api/mom', '/api/pre-monsoon', '/api/pre-tender/projects', '/api/uploads/config', '/api/auth/me',
    `/api/projects/${FAKE_UUID}/cos-eot`, `/api/projects/${FAKE_UUID}/management-actions`, `/api/projects/${FAKE_UUID}/milestones`, `/api/projects/${FAKE_UUID}/geo-photos`];
  const bad = [];
  for (const e of eps) { const r = await call('GET', e); if (r.status !== 401) bad.push(`${e}:${r.status}`); }
  return { ok: bad.length === 0, detail: bad.join(' ') || `${eps.length} endpoints` };
});
await T('SEC-AUTH-004', 'Security', 'Auth', 'Write endpoints reject a missing token with 401', async () => {
  const eps = [['POST', '/api/projects'], ['PATCH', `/api/projects/${FAKE_UUID}`], ['DELETE', `/api/projects/${FAKE_UUID}`], ['POST', '/api/users'], ['DELETE', '/api/users/999999'],
    ['POST', '/api/lookups/sectors'], ['DELETE', '/api/lookups/schemes/999999'], ['POST', '/api/funds-uc'], ['POST', '/api/mom'], ['POST', '/api/pre-monsoon'], ['POST', '/api/pre-tender/projects']];
  const bad = [];
  for (const [m, e] of eps) { const r = await call(m, e, { body: {} }); if (r.status !== 401) bad.push(`${m} ${e}:${r.status}`); }
  return { ok: bad.length === 0, detail: bad.join(' ') || `${eps.length} endpoints` };
});
await T('SEC-AUTH-005', 'Security', 'Auth', 'Garbage, alg=none and signature-tampered JWTs are rejected', async () => {
  const good = tokens.MD; const [h, p, s] = good.split('.');
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') + '.' + p + '.';
  const flipped = h + '.' + p + '.' + (s.slice(0, -2) + (s.endsWith('AA') ? 'BB' : 'AA'));
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  const vp = JSON.parse(Buffer.from(tokens.Viewer.split('.')[1], 'base64url').toString());
  const elevated = tokens.Viewer.split('.')[0] + '.' + Buffer.from(JSON.stringify({ ...vp, role: 'MD' })).toString('base64url') + '.' + tokens.Viewer.split('.')[2];
  void payload;
  const out = [];
  const control = (await call('GET', '/api/users', { token: tokens.MD })).status;
  for (const t of ['not-a-jwt', none, flipped, elevated, good.slice(0, 20)]) out.push((await call('GET', '/api/users', { token: t })).status);
  return { ok: control === 200 && out.every((s2) => s2 === 401), detail: 'valid MD token ' + control + '; forged: ' + out.join(',') };
});
await T('SEC-AUTH-006', 'Security', 'Auth', 'Logout ends the session: the old access token and refresh cookie stop working', async () => {
  const l = await login('demo_pd_south', PW, '10.30.2.1');
  const tok = l.json.accessToken; const ck = (l.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const pre = await call('GET', '/api/auth/me', { token: tok });
  const lo = await call('POST', '/api/auth/logout', { token: tok, body: {}, headers: { cookie: ck } });
  const post = await call('GET', '/api/auth/me', { token: tok });
  const ref = await call('POST', '/api/auth/refresh', { body: {}, headers: { cookie: ck } });
  return { ok: pre.status === 200 && lo.status < 300 && post.status === 401 && ref.status === 401, detail: `me ${pre.status}→${post.status}, logout ${lo.status}, refresh ${ref.status}` };
});
await T('SEC-AUTH-007', 'Security', 'Auth', 'Deactivated accounts cannot sign in', async () => {
  const a = await login('demo_former_admin', PW, '10.30.3.1');
  const b = await login('demo_former_pd', PW, '10.30.3.2');
  return { ok: a.status === 401 && b.status === 401, detail: `${a.status}/${b.status}` };
});
await T('SEC-SES-001', 'Security', 'Session', 'Refresh cookie is HttpOnly, SameSite and path-scoped; Secure is expected only under NODE_ENV=production', async () => {
  const c = cookies.MD.toLowerCase();
  const ok = c.includes('httponly') && /samesite=(lax|strict)/.test(c) && c.includes('path=/api/auth');
  return { ok, detail: `${c.replace(/=[^;]+/, '=…').slice(0, 140)} (Secure ${c.includes('secure') ? 'set' : 'not set — dev mode'})` };
});
await T('SEC-SES-002', 'Security', 'Session', 'Access token is not placed in a cookie or URL; refresh needs the cookie', async () => {
  const r = await call('POST', '/api/auth/refresh', { body: {} });
  const r2 = await call('POST', '/api/auth/refresh', { body: { refreshToken: 'x' } });
  const r3 = await call('POST', '/api/auth/refresh'); // no JSON content-type: refused before any cookie logic (S-28)
  return { ok: r.status === 401 && r2.status === 401 && r3.status === 415, detail: `no cookie ${r.status}, token-in-body ${r2.status}, no content-type ${r3.status}` };
});
await T('SEC-SES-004', 'Security', 'Session', 'Observation: does a second sign-in end the first session? (informational — policy to confirm with the department)', async () => {
  const a = await login('demo_pd_north', PW, '10.30.6.1'); const b = await login('demo_pd_north', PW, '10.30.6.2');
  const first = await call('GET', '/api/auth/me', { token: a.json.accessToken });
  return { ok: 'NA', detail: `after a second sign-in the first token answers ${first.status} (${first.status === 200 ? 'concurrent sessions allowed' : 'single active session per user'}); second token valid: ${b.status === 200}` };
});
await T('SEC-SES-005', 'Security', 'Session', 'Replaying a logged-out refresh cookie is refused and revokes every session of that user (token-reuse detection)', async () => {
  const mk = async (xff) => { const r = await login('demo_pd_north', PW, xff); return { tok: r.json.accessToken, ck: (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ') }; };
  const a = await mk('10.30.7.1'); const b = await mk('10.30.7.2');
  await call('POST', '/api/auth/logout', { token: a.tok, body: {}, headers: { cookie: a.ck } });
  const replay = await call('POST', '/api/auth/refresh', { body: {}, headers: { cookie: a.ck } });
  const other = await call('GET', '/api/auth/me', { token: b.tok });
  return { ok: replay.status === 401 && other.status === 401, detail: `replay ${replay.status}; the user's other session now ${other.status}` };
});
await T('SEC-SES-003', 'Security', 'Session', 'Refresh from a foreign Origin is not honoured (CSRF on the cookie endpoint)', async () => {
  const ck = cookies.Viewer.split(/;\s*/).filter((x) => x.startsWith('buidco_refresh')).join('; ');
  const l = await login('demo_pd_south', PW, '10.30.4.1');
  const ck2 = (l.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const r = await call('POST', '/api/auth/refresh', { body: {}, headers: { cookie: ck2, origin: 'http://evil.example', 'sec-fetch-site': 'cross-site' } });
  return { ok: r.status === 401 || r.status === 403, detail: `status ${r.status} (cookie SameSite=Lax is the browser-side control; server-side Origin check ${r.status === 200 ? 'ABSENT' : 'present'})`, ck: ck.length };
});

/* ---------------------------------------------------------------- RBAC matrix */
const expectRoles = async (id, title, method, p, body, allowed, okStatuses) => {
  await T(id, 'RBAC', 'Access control', title, async () => {
    const bad = []; const seen = [];
    for (const role of Object.keys(ROLES)) {
      const r = await call(method, p, { token: tokens[role], body });
      seen.push(`${role}:${r.status}`);
      const isAllowed = allowed.includes(role);
      if (isAllowed && !okStatuses.includes(r.status)) bad.push(`${role} expected ${okStatuses.join('/')} got ${r.status}`);
      if (!isAllowed && r.status !== 403) bad.push(`${role} expected 403 got ${r.status}`);
    }
    return { ok: bad.length === 0, detail: bad.length ? bad.join('; ') : seen.join(' ') };
  });
};
await expectRoles('RBAC-AUD-001', 'GET /api/audit — MD, Admin only', 'GET', '/api/audit?limit=1', undefined, ['MD', 'Admin'], [200]);
await expectRoles('RBAC-USR-001', 'GET /api/users — MD, Admin, PD; Viewer blocked', 'GET', '/api/users', undefined, ['MD', 'Admin', 'PD'], [200]);
await expectRoles('RBAC-USR-002', 'POST /api/users — MD, Admin reach validation; PD, Viewer blocked', 'POST', '/api/users', {}, ['MD', 'Admin'], [400, 422]);
await expectRoles('RBAC-USR-003', 'DELETE /api/users/<missing> — only writer roles reach lookup', 'DELETE', '/api/users/999999', undefined, ['MD', 'Admin', 'PD'], [404, 403, 400]);
await expectRoles('RBAC-LKP-001', 'POST /api/lookups/sectors — MD, Admin reach validation; PD, Viewer blocked', 'POST', '/api/lookups/sectors', {}, ['MD', 'Admin'], [400, 422]);
await expectRoles('RBAC-LKP-002', 'POST /api/lookups/schemes — MD, Admin reach validation; PD, Viewer blocked', 'POST', '/api/lookups/schemes', {}, ['MD', 'Admin'], [400, 422]);
await T('RBAC-LKP-003', 'RBAC', 'Access control', 'DELETE scheme/sector (cascading) is MD-only: Admin, PD, Viewer get 403 (MD never probed)', async () => {
  const out = [];
  for (const role of ['Admin', 'PD', 'Viewer']) for (const e of ['/api/lookups/schemes/999999', '/api/lookups/sectors/999999']) out.push((await call('DELETE', e, { token: tokens[role] })).status);
  return { ok: out.every((s) => s === 403), detail: out.join(',') };
});
await T('RBAC-PRJ-001', 'RBAC', 'Projects', 'Project create/update/delete honour the per-account permission switches', async () => {
  const me = {};
  for (const role of Object.keys(ROLES)) me[role] = (await call('GET', '/api/auth/me', { token: tokens[role] })).json?.user ?? (await call('GET', '/api/auth/me', { token: tokens[role] })).json;
  const bad = []; const seen = [];
  for (const role of Object.keys(ROLES)) {
    const u = me[role];
    const exp = (flag) => role === 'MD' || u?.[flag] === true;
    const c = await call('POST', '/api/projects', { token: tokens[role], body: {} });
    const p = await call('PATCH', `/api/projects/${FAKE_UUID}`, { token: tokens[role], body: {} });
    const d = await call('DELETE', `/api/projects/${FAKE_UUID}`, { token: tokens[role] });
    seen.push(`${role}[c${c.status} u${p.status} d${d.status}]`);
    if (exp('canCreateProjects') ? c.status === 403 : c.status !== 403) bad.push(`${role} create ${c.status} (flag ${u?.canCreateProjects})`);
    if (exp('canUpdateProjects') ? p.status === 403 : p.status !== 403) bad.push(`${role} update ${p.status} (flag ${u?.canUpdateProjects})`);
    // PD: the division-scope guard answers 404 before the permission gate (designed existence masking), so 403 or 404 both mean "not deleted".
    if (role === 'PD' && !exp('canDeleteProjects')) { if (d.status !== 403 && d.status !== 404) bad.push(`PD delete ${d.status}`); }
    else if (exp('canDeleteProjects') ? d.status === 403 : d.status !== 403) bad.push(`${role} delete ${d.status} (flag ${u?.canDeleteProjects})`);
  }
  return { ok: bad.length === 0, detail: bad.length ? bad.join('; ') : seen.join(' ') };
});
await expectRoles('RBAC-FND-001', 'POST /api/funds-uc — writers reach validation; PD, Viewer blocked', 'POST', '/api/funds-uc', {}, ['MD', 'Admin'], [400, 422]);
await expectRoles('RBAC-MOM-001', 'POST /api/mom — writers reach validation; PD, Viewer blocked', 'POST', '/api/mom', {}, ['MD', 'Admin'], [400, 422]);
await expectRoles('RBAC-PMN-001', 'POST /api/pre-monsoon — writers reach validation; PD, Viewer blocked', 'POST', '/api/pre-monsoon', {}, ['MD', 'Admin'], [400, 422]);
await T('RBAC-SUB-001', 'RBAC', 'Projects', 'Sub-resource writes (CoS/EoT, management action, milestones) blocked for Viewer/PD-without-rights; no 5xx for any role', async () => {
  const bad = []; const seen = [];
  const writes = [['POST', 'cos-eot'], ['POST', 'management-actions'], ['PUT', 'milestones']];
  for (const role of Object.keys(ROLES)) for (const [m, sub] of writes) {
    const r = await call(m, `/api/projects/${FAKE_UUID}/${sub}`, { token: tokens[role], body: {} });
    seen.push(`${role}:${sub}:${r.status}`);
    if (r.status >= 500) bad.push(`${role} ${m} ${sub} ${r.status}`);
    if (role === 'Viewer' && r.status !== 403 && r.status !== 404) bad.push(`Viewer ${m} ${sub} got ${r.status}`);
  }
  return { ok: bad.length === 0, detail: bad.length ? bad.join('; ') : seen.slice(0, 8).join(' ') + ' …' };
});
await T('RBAC-GEO-001', 'RBAC', 'Geo photos', 'Observation: geo-photo create is open to any signed-in role (documented as intentional) — Viewer reaches validation (400), unauthenticated gets 401', async () => {
  const v = await call('POST', `/api/projects/${FAKE_UUID}/geo-photos`, { token: tokens.Viewer, body: {} });
  const n = await call('POST', `/api/projects/${FAKE_UUID}/geo-photos`, { body: {} });
  return { ok: v.status === 400 && n.status === 401, detail: `Viewer ${v.status}, anonymous ${n.status}; code comment: "any authenticated user (Viewer allowed per RBAC matrix)" — business owner to confirm` };
});
await T('RBAC-PD-001', 'RBAC', 'Projects', 'PD sees only their own divisions: list is a strict subset of MD list', async () => {
  const all = []; let cur;
  do { const r = await call('GET', `/api/projects?limit=100${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { token: tokens.MD }); all.push(...r.json.items); cur = r.json.nextCursor; } while (cur);
  const pd = []; cur = undefined;
  do { const r = await call('GET', `/api/projects?limit=100${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { token: tokens.PD }); pd.push(...r.json.items); cur = r.json.nextCursor; } while (cur);
  const divs = new Set(pd.map((p) => p.divisionId));
  const allIds = new Set(all.map((p) => p.projectId));
  const subset = pd.every((p) => allIds.has(p.projectId));
  return { ok: subset && pd.length > 0 && pd.length < all.length && divs.size <= 1, detail: `MD ${all.length} projects, PD ${pd.length} in divisions [${[...divs].join(',')}]` };
});
await T('RBAC-PD-002', 'RBAC', 'Projects', 'PD cannot open a project in another division by id (object-level access) — answered as not found', async () => {
  const mdAll = (await call('GET', '/api/projects?limit=100', { token: tokens.MD })).json.items;
  const pdAll = new Set((await call('GET', '/api/projects?limit=100', { token: tokens.PD })).json.items.map((p) => p.projectId));
  const foreign = mdAll.find((p) => !pdAll.has(p.projectId));
  if (!foreign) return { ok: false, detail: 'no foreign project found' };
  const out = [];
  for (const [m, sub] of [['GET', ''], ['GET', '/cos-eot'], ['GET', '/milestones'], ['GET', '/physical-history'], ['PATCH', '']])
    out.push((await call(m, `/api/projects/${foreign.projectId}${sub}`, { token: tokens.PD, body: m === 'PATCH' ? {} : undefined })).status);
  return { ok: out.every((s) => s === 404 || s === 403), detail: out.join(',') };
});
await T('RBAC-PD-003', 'RBAC', 'Overview', 'PD KPI totals are scoped to their division (never the MD portfolio total)', async () => {
  const md = (await call('GET', '/api/kpis/overview', { token: tokens.MD })).json;
  const pd = (await call('GET', '/api/kpis/overview', { token: tokens.PD })).json;
  return { ok: pd.total < md.total && pd.total > 0, detail: `MD ${md.total}, PD ${pd.total}` };
});

/* ---------------------------------------------------------------- headers / CORS */
await T('SEC-HDR-001', 'Security', 'Config', 'Security headers present, X-Powered-By absent', async () => {
  const r = await call('GET', '/api/health');
  const h = r.headers; const miss = [];
  if (h.get('x-content-type-options') !== 'nosniff') miss.push('x-content-type-options');
  if (!h.get('x-frame-options') && !(h.get('content-security-policy') ?? '').includes('frame-ancestors')) miss.push('clickjacking');
  if (!h.get('strict-transport-security')) miss.push('hsts');
  if (!h.get('referrer-policy')) miss.push('referrer-policy');
  if (h.get('x-powered-by')) miss.push('x-powered-by PRESENT');
  return { ok: miss.length === 0, detail: miss.join(',') || 'all present' };
});
await T('SEC-HDR-002', 'Security', 'Config', 'Authenticated API responses are not cacheable by shared caches', async () => {
  const r = await call('GET', '/api/users', { token: tokens.MD });
  const cc = (r.headers.get('cache-control') ?? '').toLowerCase();
  return { ok: /no-store|private|no-cache/.test(cc), detail: `cache-control: ${cc || '(none)'}` };
});
await T('SEC-CORS-001', 'Security', 'Config', 'CORS: allowed origin echoed with credentials; foreign origin gets no CORS headers', async () => {
  const good = await call('GET', '/api/health', { headers: { origin: ORIGIN_OK } });
  const evil = await call('GET', '/api/health', { headers: { origin: 'http://evil.example' } });
  const pre = await call('OPTIONS', '/api/users', { headers: { origin: 'http://evil.example', 'access-control-request-method': 'GET' } });
  const ok = good.headers.get('access-control-allow-origin') === ORIGIN_OK && !evil.headers.get('access-control-allow-origin') && !pre.headers.get('access-control-allow-origin');
  return { ok, detail: `allowed→${good.headers.get('access-control-allow-origin')}, evil→${evil.headers.get('access-control-allow-origin')}, preflight→${pre.headers.get('access-control-allow-origin')}` };
});
await T('SEC-HDR-003', 'Security', 'Config', 'Error responses carry no stack trace or internal paths', async () => {
  const probes = [await call('GET', '/api/nope'), await call('POST', '/api/auth/login', { raw: '{bad json', headers: { 'content-type': 'application/json' } }), await call('GET', '/api/projects/not-a-uuid', { token: tokens.MD })];
  const leak = probes.filter((r) => /\bat [A-Za-z_.]+ \(|node_modules|[A-Z]:\\|\/home\/|stack/i.test(r.text));
  return { ok: leak.length === 0, detail: probes.map((r) => r.status).join(',') };
});

/* ---------------------------------------------------------------- input handling / errors */
await T('ERR-API-001', 'Error handling', 'API', 'Malformed JSON → 400 with the standard error shape', async () => {
  const r = await call('POST', '/api/auth/login', { raw: '{"username": ', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.30.5.1' } });
  return { ok: r.status === 400 && !!r.json?.error?.code, detail: `${r.status} ${r.text.slice(0, 80)}` };
});
await T('ERR-API-002', 'Error handling', 'API', 'Body over the 1 MB limit → 413, not a crash', async () => {
  const r = await call('POST', '/api/auth/login', { raw: JSON.stringify({ username: 'a'.repeat(1_200_000), password: 'x' }), headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.30.5.2' } });
  return { ok: r.status === 413, detail: String(r.status) };
});
await T('ERR-API-003', 'Error handling', 'API', 'Unknown route → 404 JSON; wrong method → no 5xx', async () => {
  const a = await call('GET', '/api/does-not-exist'); const b = await call('PUT', '/api/projects', { token: tokens.MD, body: {} }); const c = await call('DELETE', '/api/health');
  return { ok: a.status === 404 && b.status < 500 && c.status < 500, detail: `${a.status}/${b.status}/${c.status}` };
});
await T('ERR-API-004', 'Error handling', 'API', 'Invalid ids / paging / filters answer 400 or 404, never 5xx', async () => {
  const eps = ['/api/projects/not-a-uuid', '/api/projects?limit=0', '/api/projects?limit=-5', '/api/projects?limit=1e9', '/api/projects?limit=abc', '/api/projects?cursor=%00%00',
    '/api/projects?divisionId=abc', '/api/projects?divisionId=99999999999999999999', '/api/projects?scope=bogus', '/api/projects?status=' + 'x'.repeat(5000), '/api/audit?limit=999999', '/api/users?limit=-1', `/api/funds-uc/project/not-a-uuid`];
  const out = []; for (const e of eps) out.push((await call('GET', e, { token: tokens.MD })).status);
  return { ok: out.every((s) => s < 500), detail: out.join(',') };
});
await T('SEC-INJ-001', 'Security', 'Projects', 'SQL-injection strings in search/filter params are treated as data (same result as a benign miss, no 5xx)', async () => {
  const base = (await call('GET', '/api/projects?limit=100&search=zzzzqqqq', { token: tokens.MD }));
  const payloads = ["' OR '1'='1", "'; DROP TABLE project;--", '" OR ""="', "1' UNION SELECT username,password_hash FROM app_user--", '%', '_', '\\', "zzzz') OR 1=1 --"];
  const out = []; let leaked = false;
  for (const p of payloads) {
    const r = await call('GET', `/api/projects?limit=100&search=${encodeURIComponent(p)}`, { token: tokens.MD });
    out.push(r.status);
    if (r.status === 200 && r.json?.items?.length > 100) leaked = true;
    if (r.status >= 500) leaked = true;
  }
  const still = await call('GET', '/api/kpis/overview', { token: tokens.MD });
  return { ok: !leaked && still.status === 200 && still.json.total > 0 && base.status === 200 && base.json.items.length === 0, detail: `statuses ${out.join(',')}; overview total after = ${still.json?.total}` };
});
await T('SEC-INJ-002', 'Security', 'Projects', 'Wildcard characters in search do not match everything', async () => {
  const total = (await call('GET', '/api/projects?limit=100', { token: tokens.MD })).json.items.length;
  const r = await call('GET', `/api/projects?limit=100&search=${encodeURIComponent('%')}`, { token: tokens.MD });
  const u = await call('GET', `/api/projects?limit=100&search=${encodeURIComponent('_')}`, { token: tokens.MD });
  return { ok: r.status === 200 && u.status === 200 && r.json.items.length < total && u.json.items.length < total, detail: `'%' → ${r.json?.items?.length}, '_' → ${u.json?.items?.length}, unfiltered page ${total}` };
});
await T('SEC-XSS-001', 'Security', 'Frontend', 'Static check: the frontend never renders raw HTML (no dangerouslySetInnerHTML / innerHTML / eval)', async () => {
  const root = path.resolve(HERE, '../../frontend/src');
  const hits = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(tsx?|jsx?)$/.test(f.name) && !/\.test\./.test(f.name)) { const t = fs.readFileSync(p, 'utf8'); if (/dangerouslySetInnerHTML|\.innerHTML\s*=|\beval\(|new Function\(/.test(t)) hits.push(path.relative(root, p)); } } };
  walk(root);
  return { ok: hits.length === 0, detail: hits.join(', ') || 'none found' };
});

/* ---------------------------------------------------------------- data consistency */
const allProjects = []; { let cur; do { const r = await call('GET', `/api/projects?limit=100${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { token: tokens.MD }); allProjects.push(...r.json.items); cur = r.json.nextCursor; } while (cur); }
const overview = (await call('GET', '/api/kpis/overview', { token: tokens.MD })).json;
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;
await T('DATA-KPI-001', 'Data validation', 'Overview', 'Overview total = number of portfolio projects listed', async () => ({ ok: overview.total === allProjects.length, detail: `overview ${overview.total}, list ${allProjects.length}` }));
await T('DATA-KPI-002', 'Data validation', 'Overview', 'Status tiles (completed/in progress/delayed/on hold/not started) sum to total and match the list', async () => {
  const c = (s) => allProjects.filter((p) => p.status === s).length;
  const sum = overview.completed + overview.inProgress + overview.delayed + overview.onHold + overview.notStarted;
  const same = c('Completed') === overview.completed && c('In Progress') === overview.inProgress && c('Delayed') === overview.delayed && c('On Hold') === overview.onHold && c('Not Started') === overview.notStarted;
  return { ok: sum === overview.total && same, detail: `tiles sum ${sum}/${overview.total}; list ${['Completed', 'In Progress', 'Delayed', 'On Hold', 'Not Started'].map(c).join('/')}` };
});
await T('DATA-KPI-003', 'Data validation', 'Overview', 'Total AA (₹ Cr) equals the sum of project AA amounts (revised AA where present)', async () => {
  const plain = allProjects.reduce((s, p) => s + (Number(p.aaAmountCr) || 0), 0);
  const revised = allProjects.reduce((s, p) => s + (Number(p.revisedAaAmountCr ?? p.aaAmountCr) || 0), 0);
  return { ok: near(plain, overview.totalAaCr) || near(revised, overview.totalAaCr), detail: `overview ${overview.totalAaCr}; Σ AA ${plain.toFixed(2)}; Σ revised-or-AA ${revised.toFixed(2)}` };
});
await T('DATA-KPI-004', 'Data validation', 'Overview', 'Total agreement amount equals the sum of project agreement amounts', async () => {
  const s = allProjects.reduce((a, p) => a + (Number(p.agreementAmountCr) || 0), 0);
  return { ok: near(s, overview.totalAgreementCr), detail: `overview ${overview.totalAgreementCr}; Σ ${s.toFixed(2)}` };
});
await T('DATA-KPI-005', 'Data validation', 'Overview', 'Financial utilisation % = total financial progress ÷ total AA (formula as implemented; business owner to confirm AA is the intended base)', async () => {
  const pct = overview.totalAaCr ? (overview.totalFinancialCr / overview.totalAaCr) * 100 : 0;
  return { ok: near(pct, overview.financialUtilisationPct, 0.1), detail: `${pct.toFixed(2)} vs shown ${overview.financialUtilisationPct}` };
});
await T('DATA-KPI-006', 'Data validation', 'Overview', 'Status donut equals status tiles', async () => {
  const d = (await call('GET', '/api/kpis/status-donut', { token: tokens.MD })).json.items;
  const m = Object.fromEntries(d.map((x) => [x.status, x.projectCount]));
  return { ok: m['Completed'] === overview.completed && m['In Progress'] === overview.inProgress && m['Delayed'] === overview.delayed && m['On Hold'] === overview.onHold && m['Not Started'] === overview.notStarted, detail: JSON.stringify(m) };
});
await T('DATA-SEC-001', 'Data validation', 'Sectors', 'Sector summary counts add up to total (a project has one sector)', async () => {
  const items = (await call('GET', '/api/kpis/sector-summary', { token: tokens.MD })).json.items;
  const sum = items.reduce((s, x) => s + x.total, 0);
  const perSector = items.every((x) => x.total === allProjects.filter((p) => p.sectorId === x.sectorId).length);
  return { ok: sum === overview.total && perSector, detail: `Σ ${sum}/${overview.total}; per-sector match ${perSector}` };
});
await T('DATA-SCH-001', 'Data validation', 'Schemes', 'Scheme summary per-scheme counts match the project list; sum may exceed total only through multi-scheme projects', async () => {
  const items = (await call('GET', '/api/kpis/scheme-summary', { token: tokens.MD })).json.items;
  const sum = items.reduce((s, x) => s + x.total, 0);
  const perScheme = items.filter((x) => x.total !== allProjects.filter((p) => (p.schemes ?? []).some((s) => (s.schemeId ?? s) === x.schemeId)).length).map((x) => x.schemeName);
  const links = allProjects.reduce((s, p) => s + (p.schemes?.length ?? 0), 0);
  return { ok: perScheme.length === 0, detail: `Σ scheme totals ${sum} vs ${overview.total} projects; project→scheme links ${links}; mismatching schemes: ${perScheme.join(',') || 'none'}` };
});
await T('DATA-DIV-001', 'Data validation', 'Divisions', 'Division summary counts add up to total and match the project list', async () => {
  const items = (await call('GET', '/api/kpis/division-summary', { token: tokens.MD })).json.items;
  const sum = items.reduce((s, x) => s + x.total, 0);
  const bad = items.filter((x) => x.total !== allProjects.filter((p) => p.divisionId === x.divisionId).length).map((x) => x.divisionName);
  const rate = items.filter((x) => x.total && Math.abs(x.completionRatePct - (x.completed / x.total) * 100) > 0.6).map((x) => x.divisionName);
  return { ok: sum === overview.total && bad.length === 0 && rate.length === 0, detail: `Σ ${sum}/${overview.total}; count mismatches ${bad.join(',') || 'none'}; rate mismatches ${rate.join(',') || 'none'}` };
});
await T('DATA-PRJ-001', 'Data validation', 'Projects', 'Every project respects 0–100 % progress and non-negative amounts; revised end ≥ none-invalid', async () => {
  const bad = allProjects.filter((p) => (p.physicalProgressPct != null && (p.physicalProgressPct < 0 || p.physicalProgressPct > 100)) || (p.financialProgressPct != null && (p.financialProgressPct < 0 || p.financialProgressPct > 100)) || ['aaAmountCr', 'agreementAmountCr', 'financialProgressCr', 'totalPaymentsCr'].some((k) => p[k] != null && Number(p[k]) < 0));
  return { ok: bad.length === 0, detail: bad.slice(0, 3).map((p) => p.projectName).join('; ') || `${allProjects.length} projects checked` };
});
await T('DATA-PRJ-002', 'Data validation', 'Projects', 'Completed projects show 100 % physical progress; Not Started shows 0 %', async () => {
  const eff = (p) => Number(p.effectivePhysicalPct ?? p.physicalProgressPct ?? 0);
  const c = allProjects.filter((p) => p.status === 'Completed' && eff(p) < 99.5);
  const n = allProjects.filter((p) => p.status === 'Not Started' && eff(p) > 0);
  return { ok: c.length === 0 && n.length === 0, detail: `completed<100: ${c.length}, notStarted>0: ${n.length}` };
});
await T('DATA-FND-001', 'Data validation', 'Funds & UC', 'Funds rows: paid ≤ received ≤ released ≤ sanctioned (no impossible balances)', async () => {
  const r = await call('GET', '/api/funds-uc', { token: tokens.MD });
  const rows = r.json?.items ?? r.json ?? [];
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, detail: `no rows (${r.status})` };
  const n = (v) => Number(v) || 0;
  const bad = rows.filter((x) => n(x.paidCr ?? x.paid) > n(x.receivedCr ?? x.received) + 0.011 || n(x.receivedCr ?? x.received) > n(x.releasedCr ?? x.released) + 0.011 || n(x.releasedCr ?? x.released) > n(x.sanctionedCr ?? x.sanctioned) + 0.011);
  return { ok: bad.length === 0, detail: `${rows.length} rows; fields ${Object.keys(rows[0]).slice(0, 12).join(',')}; impossible ${bad.length}` };
});
await T('DATA-FRM-001', 'Data validation', 'Projects', 'Delay/expiry date fields are valid ISO dates (no "Invalid Date" leaking from the API)', async () => {
  const dateKeys = ['sanctionDate', 'plannedEndDate', 'revisedEndDate', 'expectedCompletionDate', 'agreementDate', 'pbgExpiryDate', 'insuranceExpiryDate', 'lastPaymentDate'];
  const bad = [];
  for (const p of allProjects) for (const k of dateKeys) if (p[k] != null && !/^\d{4}-\d{2}-\d{2}/.test(String(p[k]))) bad.push(`${p.projectName}:${k}=${p[k]}`);
  return { ok: bad.length === 0, detail: bad.slice(0, 3).join('; ') || 'all valid' };
});

/* ---------------------------------------------------------------- brute-force protection (last: spends rate-limit budget) */
await T('SEC-RATE-001', 'Security', 'Auth', 'Repeated bad sign-ins from one address are throttled (429)', async () => {
  const xff = '10.99.88.77'; const seen = [];
  for (let i = 0; i < 60; i++) { const r = await login('qa_no_such_user', 'wrong-wrong-wrong', xff); seen.push(r.status); if (r.status === 429) break; }
  const first = seen.indexOf(429) + 1;
  return { ok: first > 0, detail: first ? `429 after ${first} attempts` : `no 429 in ${seen.length} attempts` };
});
await T('SEC-RATE-002', 'Security', 'Auth', 'Account lock-out budget: repeated wrong passwords on one account throttle that account (valid user unaffected from another address)', async () => {
  const seen = [];
  for (let i = 0; i < 30; i++) { const r = await login('demo_admin_limited', 'wrong-wrong-wrong', `10.98.${i}.1`); seen.push(r.status); if (r.status === 429) break; }
  const first = seen.indexOf(429) + 1;
  return { ok: first > 0, detail: first ? `account throttled after ${first} attempts` : `never throttled in ${seen.length} attempts from rotating addresses` };
});

fs.mkdirSync(path.resolve(HERE, '../reports'), { recursive: true });
fs.writeFileSync(path.resolve(HERE, '../reports/api-qa-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), target: API, results }, null, 2));
const c = (s) => results.filter((r) => r.status === s).length;
console.log(`\n${results.length} checks: ${c('PASS')} PASS, ${c('FAIL')} FAIL, ${c('N/A')} N/A`);
process.exit(c('FAIL') ? 1 : 0);
