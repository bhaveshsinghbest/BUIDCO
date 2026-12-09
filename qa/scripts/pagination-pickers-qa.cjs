/**
 * BUIDCo QA — lists that used to stop at the API's first page (09-Dec).
 *
 * The Add Action and MoM project pickers, the MoM list and the Overview
 * drill-down each fetched a single page (limit 100 / 50) and silently dropped
 * everything after it. With 125 projects in the synthetic data, the picker had
 * to offer all 125. LOCAL stack only.
 *
 *   QA_PASSWORD_FILE=... node qa/scripts/pagination-pickers-qa.cjs
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.resolve(__dirname, '../../frontend/node_modules/playwright'));

const BASE = process.env.QA_WEB ?? 'http://localhost:5185';
const API = process.env.QA_API ?? 'http://localhost:4014';
for (const u of [BASE, API]) if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) { console.error('Local targets only.'); process.exit(2); }
const PW = (process.env.DEMO_ACCOUNT_PASSWORD ?? (process.env.QA_PASSWORD_FILE ? fs.readFileSync(process.env.QA_PASSWORD_FILE, 'utf8') : '')).trim();
if (PW.length < 12) { console.error('Set QA_PASSWORD_FILE.'); process.exit(2); }

const results = [];
const rec = (id, title, ok, detail = '') => {
  const status = ok ? 'PASS' : 'FAIL';
  results.push({ id, title, status, detail: String(detail).slice(0, 500) });
  console.log(`${status.padEnd(4)} ${id}  ${title}${detail ? '  — ' + String(detail).slice(0, 220) : ''}`);
};
async function gotoApp(page, p) {
  await page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, p);
  await page.waitForTimeout(1500);
}

(async () => {
  const login = await (await fetch(API + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.60.0.10' },
    body: JSON.stringify({ username: 'demo_md', password: PW }),
  })).json();
  const auth = { authorization: `Bearer ${login.accessToken}` };
  const head = await (await fetch(`${API}/api/projects?limit=1`, { headers: auth })).json();
  const total = head.total;
  console.log(`API reports ${total} projects`);

  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|40[13] /.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + '/login');
  await page.locator('input[autocomplete="username"]').fill('demo_md');
  await page.locator('input[autocomplete="current-password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');

  // Add Action dialog project picker
  await gotoApp(page, '/management-actions');
  await page.getByRole('button', { name: /add action/i }).first().click();
  await page.waitForTimeout(1800);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i; // project option values are UUIDs
  const opts = await page.locator("select option").evaluateAll((os) => os.map((o) => o.value));
  const projectOpts = opts.filter((v) => UUID.test(v));
  rec('UI-PAG-060', `Add Action: project picker offers all ${total} projects (was capped at 100)`,
    projectOpts.length === total, `${projectOpts.length} options`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // MoM: add dialog picker + list
  await gotoApp(page, '/mom');
  await page.waitForTimeout(1200);
  const momApi = await (await fetch(`${API}/api/mom?limit=100`, { headers: auth })).json();
  const momShown = (await page.getByText(/of \d+ shown/).first().textContent().catch(() => ''))?.trim();
  rec('UI-PAG-061', `MoM list header counts every meeting (API has ${momApi.items.length}${momApi.nextCursor ? '+' : ''})`,
    new RegExp(`of ${momApi.items.length} shown`).test(momShown ?? ''), momShown);

  await page.getByRole('button', { name: /add (mom|meeting|minutes)|new (mom|meeting)|\+ ?add/i }).first().click().catch(() => {});
  await page.waitForTimeout(1500);
  const momOpts = await page.locator("select option").evaluateAll((os) => os.map((o) => o.value));
  const momProjects = momOpts.filter((v) => UUID.test(v));
  rec('UI-PAG-062', `MoM form: project picker offers all ${total} projects`,
    momProjects.length === total, `${momProjects.length} options of ${momOpts.length} select options`);

  rec('UI-PAG-070', 'No console errors or uncaught exceptions', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();
  const out = path.resolve(__dirname, '../reports/pagination-pickers-results.json');
  fs.writeFileSync(out, JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
  const failed = results.filter((r) => r.status !== 'PASS');
  console.log(`\n${results.length - failed.length} PASS, ${failed.length} FAIL → ${out}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
