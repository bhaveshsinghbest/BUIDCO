/**
 * BUIDCo QA — pagination in the browser (09-Dec bhaveshTask.md).
 *
 * LOCAL stack only. Drives the Projects register, CoS/EoT and Audit Trail as
 * the MD (real UI, real API, synthetic `buidco_demo` data) and checks serial
 * numbers, range text, First/Previous/Next/Last, page-size changes, filter
 * resets, last-page behaviour, empty states and small-screen layout. The UI's
 * row order is compared with the API's own cursor walk so a duplicate or
 * skipped row cannot hide behind correct-looking numbers.
 *
 *   QA_PASSWORD_FILE=... node qa/scripts/pagination-ui-qa.cjs
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.resolve(__dirname, '../../frontend/node_modules/playwright'));

const BASE = process.env.QA_WEB ?? 'http://localhost:5185';
const API = process.env.QA_API ?? 'http://localhost:4014';
for (const u of [BASE, API]) {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) { console.error('Local targets only.'); process.exit(2); }
}
const PW = (process.env.DEMO_ACCOUNT_PASSWORD ?? (process.env.QA_PASSWORD_FILE ? fs.readFileSync(process.env.QA_PASSWORD_FILE, 'utf8') : '')).trim();
if (PW.length < 12) { console.error('Set QA_PASSWORD_FILE.'); process.exit(2); }

const results = [];
const rec = (id, title, ok, detail = '') => {
  const status = ok ? 'PASS' : 'FAIL';
  results.push({ id, title, status, detail: String(detail).slice(0, 500) });
  console.log(`${status.padEnd(4)} ${id}  ${title}${detail ? '  — ' + String(detail).slice(0, 220) : ''}`);
};
const noise = (t) => /favicon|Download the React DevTools|Failed to load resource: the server responded with a status of 40[13] /.test(t);
const seq = (a, from) => a.every((v, i) => v === String(from + i));

async function apiToken() {
  const r = await fetch(API + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.60.0.9' },
    body: JSON.stringify({ username: 'demo_md', password: PW }),
  });
  return (await r.json()).accessToken;
}
async function apiProjects(token, filters = {}) {
  const items = [];
  let cursor;
  for (let i = 0; i < 50; i++) {
    const qs = new URLSearchParams({ ...filters, limit: '100', ...(cursor ? { cursor } : {}) });
    const r = await (await fetch(`${API}/api/projects?${qs}`, { headers: { authorization: `Bearer ${token}` } })).json();
    items.push(...r.items);
    if (!r.nextCursor) break;
    cursor = r.nextCursor;
  }
  return items;
}

async function gotoApp(page, p) {
  await page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, p);
  await page.waitForTimeout(900);
}
async function settle(page) {
  await page.waitForFunction(() => !/loading…/.test(document.querySelector('nav[aria-label="Pagination"]')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(250);
}
const rowsOf = async (page) => page.$$eval('tbody tr', (trs) => trs.map((tr) => {
  const td = tr.querySelectorAll('td');
  return { sno: td[0]?.textContent?.trim() ?? '', name: td[1]?.textContent?.trim() ?? '' };
}));
const status = async (page) => (await page.locator('nav[aria-label="Pagination"] [aria-live]').first().textContent())?.replace(/\s+/g, ' ').trim() ?? '';
const pageLabel = async (page) => (await page.locator('nav[aria-label="Pagination"]').textContent())?.match(/Page \d+ of \d+/)?.[0] ?? '';
const btn = (page, name) => page.locator('nav[aria-label="Pagination"]').getByRole('button', { name });
async function press(page, name) { await btn(page, name).click(); await settle(page); }
async function enabled(page, name) { return !(await btn(page, name).isDisabled()); }

(async () => {
  const token = await apiToken();
  const all = await apiProjects(token);
  const total = all.length;
  console.log(`API reports ${total} projects`);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !noise(m.text())) errors.push(m.text()); });

  await page.goto(BASE + '/login');
  await page.locator('input[autocomplete="username"]').fill('demo_md');
  await page.locator('input[autocomplete="current-password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape'); // MD briefing dialog
  await page.waitForTimeout(300);

  /* ------------------------------ Projects ------------------------------ */
  await gotoApp(page, '/projects');
  await page.locator('nav[aria-label="Pagination"]').waitFor({ timeout: 15000 });
  await settle(page);

  const uiNames = [];
  let r1 = await rowsOf(page);
  rec('UI-PAG-001', `Projects page 1: ${r1.length} rows numbered 1–${r1.length}, status "Showing 1–50 of ${total}"`,
    r1.length === 50 && seq(r1.map((r) => r.sno), 1) && (await status(page)).includes(`Showing 1–50 of ${total}`) && (await pageLabel(page)) === 'Page 1 of 3',
    `${r1[0]?.sno}…${r1.at(-1)?.sno} | ${await status(page)} | ${await pageLabel(page)}`);
  uiNames.push(...r1.map((r) => r.name));
  rec('UI-PAG-002', 'Projects page 1: First and Previous disabled, Next and Last enabled',
    !(await enabled(page, 'First page')) && !(await enabled(page, 'Previous page')) && (await enabled(page, 'Next page')) && (await enabled(page, 'Last page')));

  await press(page, 'Next page');
  const r2 = await rowsOf(page);
  rec('UI-PAG-003', 'Projects page 2 continues at 51 and ends at 100 (the reported defect was 1–47 on page 2)',
    r2.length === 50 && seq(r2.map((r) => r.sno), 51) && (await status(page)).includes(`Showing 51–100 of ${total}`),
    `${r2[0]?.sno}…${r2.at(-1)?.sno} | ${await status(page)}`);
  uiNames.push(...r2.map((r) => r.name));

  await press(page, 'Next page');
  const r3 = await rowsOf(page);
  rec('UI-PAG-004', `Projects last (incomplete) page: ${total - 100} rows numbered 101–${total}; Next/Last disabled`,
    r3.length === total - 100 && seq(r3.map((r) => r.sno), 101) && !(await enabled(page, 'Next page')) && !(await enabled(page, 'Last page')) && (await status(page)).includes(`Showing 101–${total} of ${total}`),
    `${r3[0]?.sno}…${r3.at(-1)?.sno} | ${await status(page)}`);
  uiNames.push(...r3.map((r) => r.name));

  rec('UI-PAG-005', 'Projects: rows across the 3 pages are exactly the API order — none duplicated, none skipped',
    uiNames.length === total && JSON.stringify(uiNames) === JSON.stringify(all.map((p) => p.projectName)),
    `${uiNames.length} UI rows vs ${total} API rows`);

  await press(page, 'Previous page');
  const back = await rowsOf(page);
  await press(page, 'First page');
  const firstAgain = await rowsOf(page);
  await press(page, 'Last page');
  const lastAgain = await rowsOf(page);
  rec('UI-PAG-006', 'Projects: Previous → page 2, First → page 1, Last → final page',
    back[0]?.sno === '51' && firstAgain[0]?.sno === '1' && lastAgain[0]?.sno === '101' && lastAgain.at(-1)?.sno === String(total));

  // Page size
  await press(page, 'First page');
  await page.locator('select[aria-label="Rows per page"]').selectOption('25');
  await settle(page);
  const s1 = await rowsOf(page);
  const pages25 = Math.ceil(total / 25);
  rec('UI-PAG-007', `Projects: rows per page 25 → ${pages25} pages, page 1 = 1–25`,
    s1.length === 25 && seq(s1.map((r) => r.sno), 1) && (await pageLabel(page)) === `Page 1 of ${pages25}`, await pageLabel(page));
  await press(page, 'Last page');
  const s2 = await rowsOf(page);
  rec('UI-PAG-008', `Projects: size 25 last page = ${total - (pages25 - 1) * 25} rows numbered ${(pages25 - 1) * 25 + 1}–${total}`,
    s2.length === total - (pages25 - 1) * 25 && seq(s2.map((r) => r.sno), (pages25 - 1) * 25 + 1), `${s2[0]?.sno}…${s2.at(-1)?.sno}`);
  await page.locator('select[aria-label="Rows per page"]').selectOption('100');
  await settle(page);
  const s3 = await rowsOf(page);
  rec('UI-PAG-009', 'Projects: changing size while on the last page returns to page 1 (100 rows, 2 pages)',
    s3.length === 100 && s3[0]?.sno === '1' && (await pageLabel(page)) === 'Page 1 of 2', `${s3.length} rows, ${await pageLabel(page)}`);
  await page.locator('select[aria-label="Rows per page"]').selectOption('50');
  await settle(page);

  // Sorting is page-local: numbering stays positional, rows are the page's own
  await press(page, 'Next page');
  const beforeSort = await rowsOf(page);
  await page.getByRole('button', { name: /project name/i }).first().click().catch(() => {});
  await page.waitForTimeout(400);
  const afterSort = await rowsOf(page);
  rec('UI-PAG-010', 'Projects: sorting a column on page 2 keeps S.No. 51–100 and the same 50 rows',
    afterSort.length === 50 && seq(afterSort.map((r) => r.sno), 51) &&
      JSON.stringify([...afterSort.map((r) => r.name)].sort()) === JSON.stringify([...beforeSort.map((r) => r.name)].sort()),
    `sorted order differs from before: ${JSON.stringify(afterSort.map((r) => r.name)) !== JSON.stringify(beforeSort.map((r) => r.name))}`);

  // Filter change from page 2 resets to page 1
  const delayed = await apiProjects(token, { status: 'Delayed' });
  await gotoApp(page, '/projects?status=Delayed');
  await settle(page);
  const f1 = await rowsOf(page);
  const fStatus = await status(page);
  rec('UI-PAG-011', `Projects: applying a filter while on page 2 returns to page 1 and the total becomes the filtered count (${delayed.length})`,
    f1[0]?.sno === '1' && fStatus.includes(`of ${delayed.length} `) && f1.length === Math.min(50, delayed.length),
    `${fStatus} | first S.No. ${f1[0]?.sno}`);
  const fNames = f1.map((r) => r.name);
  // The name sort applied in UI-PAG-010 is still active (sort state is the
  // table's own and survives filtering), so compare membership, not order.
  const apiFiltered = delayed.slice(0, 50).map((p) => p.projectName);
  const sameSet = JSON.stringify([...fNames].sort()) === JSON.stringify([...apiFiltered].sort());
  rec('UI-PAG-012', 'Projects: filtered rows are exactly the API filtered set (sort from the previous step still applies)',
    sameSet, `UI ${fNames.length} rows, API ${apiFiltered.length}; same set: ${sameSet}`);

  await gotoApp(page, '/projects?priority=High');
  await settle(page);
  const high = await apiProjects(token, { priority: 'High' });
  const hStatus = await status(page);
  rec('UI-PAG-013', `Projects: priority filter counts all pages (${high.length} High-priority across the register, not just the first page)`,
    hStatus.includes(`of ${high.length} `), hStatus);

  await gotoApp(page, '/projects?search=zzzz-no-match-xyz');
  await settle(page);
  rec('UI-PAG-014', 'Projects: a search with no match shows the empty state, "No projects" and disabled pager',
    (await status(page)).startsWith('No project') && !(await enabled(page, 'Next page')) && !(await enabled(page, 'Last page')) && (await page.getByText('No projects found').count()) > 0,
    await status(page));

  await gotoApp(page, '/projects');
  await settle(page);

  /* ------------------------------ CoS / EoT ------------------------------ */
  await gotoApp(page, '/cos-eot');
  await page.locator('nav[aria-label="Pagination"]').waitFor({ timeout: 15000 });
  await settle(page);
  const cosRows = async () => page.$$eval('tbody tr', (trs) => trs.map((tr) => tr.querySelector('td')?.textContent?.trim() ?? ''));
  const cos1 = await cosRows();
  const cosStatus = await status(page);
  const cosTotal = Number(cosStatus.match(/of (\d+)/)?.[1] ?? NaN);
  rec('UI-PAG-020', `CoS/EoT page 1: 25 rows numbered 1–25, "Showing 1–25 of ${cosTotal}"`,
    cos1.length === 25 && seq(cos1, 1) && cosStatus.includes(`Showing 1–25 of ${cosTotal}`) && (await pageLabel(page)) === `Page 1 of ${Math.ceil(cosTotal / 25)}`, `${cosStatus} | ${await pageLabel(page)}`);
  await press(page, 'Next page');
  const cos2 = await cosRows();
  rec('UI-PAG-021', `CoS/EoT page 2 continues at 26 and ends at ${cosTotal} (${cosTotal - 25} rows); Next/Last disabled`,
    cos2.length === cosTotal - 25 && seq(cos2, 26) && !(await enabled(page, 'Next page')) && !(await enabled(page, 'Last page')), `${cos2[0]}…${cos2.at(-1)} | ${await status(page)}`);
  await press(page, 'First page');
  const cos1b = await cosRows();
  await press(page, 'Last page');
  const cosL = await cosRows();
  rec('UI-PAG-022', 'CoS/EoT: First returns to 1, Last jumps to the final page',
    cos1b[0] === '1' && cosL[0] === '26');
  await gotoApp(page, '/');

  /* ------------------------------ Audit trail ------------------------------ */
  await gotoApp(page, '/audit');
  await page.getByRole('button', { name: /First/ }).first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  const auditFoot = async () => (await page.locator('span.tabular-nums', { hasText: /Page \d+/ }).first().textContent())?.replace(/\s+/g, ' ').trim() ?? '';
  const a1 = await auditFoot();
  await page.getByRole('button', { name: /Next →/ }).click();
  await page.waitForTimeout(900);
  const a2 = await auditFoot();
  await page.getByRole('button', { name: /Prev/ }).click();
  await page.waitForTimeout(900);
  const a1b = await auditFoot();
  rec('UI-PAG-030', 'Audit trail: row range advances 1–25 → 26–50 and Previous returns to 1–25',
    a1.includes('rows 1–25') && a2.includes('rows 26–50') && a1b.includes('rows 1–25'), `${a1} | ${a2} | ${a1b}`);

  /* ------------------------------ Responsive ------------------------------ */
  for (const w of [768, 390, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    await gotoApp(page, '/projects');
    await page.locator('nav[aria-label="Pagination"]').waitFor({ timeout: 15000 });
    await settle(page);
    const m = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Pagination"]');
      const r = nav.getBoundingClientRect();
      const btns = [...nav.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
      return {
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        navRight: Math.round(r.right), vw: window.innerWidth,
        clipped: btns.filter((b) => b.right > window.innerWidth + 1 || b.left < -1).length,
      };
    });
    rec(`UI-PAG-04${[768, 390, 320].indexOf(w)}`, `Pager fits at ${w}px (no page overflow, no clipped buttons)`,
      m.docOverflow <= 1 && m.clipped === 0, JSON.stringify(m));
  }

  rec('UI-PAG-050', 'No console errors or uncaught exceptions during the whole run', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();
  const out = path.resolve(__dirname, '../reports/pagination-ui-results.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ ranAt: new Date().toISOString(), web: BASE, results }, null, 2));
  const failed = results.filter((r) => r.status !== 'PASS');
  console.log(`\n${results.length - failed.length} PASS, ${failed.length} FAIL → ${out}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
