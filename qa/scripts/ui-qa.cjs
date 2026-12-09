/**
 * BUIDCo QA — browser checks: role-based navigation, direct-URL access,
 * console health, page timings, responsive overflow and an axe-core WCAG scan.
 *
 * LOCAL stack only (default frontend http://localhost:5185). Reads the demo
 * password from QA_PASSWORD_FILE (never printed). axe-core is loaded from
 * QA_AXE_PATH (a copy outside the repo) so the project's dependencies are
 * untouched. Results: qa/reports/ui-qa-results.json
 *
 *   QA_PASSWORD_FILE=... QA_AXE_PATH=.../axe.min.js node qa/scripts/ui-qa.cjs
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.resolve(__dirname, '../../frontend/node_modules/playwright'));

const BASE = process.env.QA_WEB ?? 'http://localhost:5185';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) { console.error('Local targets only.'); process.exit(2); }
const PW = (process.env.DEMO_ACCOUNT_PASSWORD ?? (process.env.QA_PASSWORD_FILE ? fs.readFileSync(process.env.QA_PASSWORD_FILE, 'utf8') : '')).trim();
if (PW.length < 12) { console.error('Set QA_PASSWORD_FILE.'); process.exit(2); }
const AXE = process.env.QA_AXE_PATH ? fs.readFileSync(process.env.QA_AXE_PATH, 'utf8') : null;

const PAGES = [
  ['/', 'Overview'], ['/sectors', 'Sectors'], ['/schemes', 'Schemes'], ['/projects', 'Projects'], ['/divisions', 'Divisions'],
  ['/cos-eot', 'CoS / EoT'], ['/management-actions', 'Management Action'], ['/gaps', 'Outstanding Gaps'], ['/pre-monsoon', 'Pre-Monsoon Prep'],
  ['/funds-uc', 'Funds Flow & UC'], ['/mom', 'MoM'], ['/om', 'O&M'], ['/audit', 'Audit Trail'], ['/users', 'User Management'], ['/input-sheet', 'Input Sheet'],
];
const ROLES = { MD: 'demo_md', Admin: 'demo_admin', PD: 'demo_pd', Viewer: 'demo_viewer' };
const results = [];
const rec = (id, category, module, title, ok, detail = '') => {
  const status = ok === 'NA' ? 'N/A' : ok ? 'PASS' : 'FAIL';
  results.push({ id, category, module, title, status, detail: String(detail).slice(0, 600) });
  console.log(`${status.padEnd(4)} ${id}  ${title}${detail ? '  — ' + String(detail).slice(0, 200) : ''}`);
};
const noise = (t) => /favicon|Download the React DevTools|Failed to load resource: the server responded with a status of 40[13] /.test(t);

/** Navigate inside the SPA without a page reload (a reload would call /api/auth/refresh, limited to 20/min per address). */
async function gotoApp(page, p) {
  await page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, p);
  await page.waitForTimeout(900);
}
async function signIn(browser, user, viewport) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !noise(m.text())) errors.push(m.text()); });
  await page.goto(BASE + '/login');
  await page.locator('input[autocomplete="username"]').fill(user);
  await page.locator('input[autocomplete="current-password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  // PD: second step — pick the first division offered.
  try {
    await Promise.race([
      page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 8000 }),
      page.getByRole('button', { name: /continue|select|sign in/i }).first().waitFor({ timeout: 8000 }).then(() => null),
    ]);
  } catch { /* handled below */ }
  if (new URL(page.url()).pathname === '/login') {
    const opt = page.locator('button, [role="radio"], [role="option"]').filter({ hasText: /bankipur|division/i }).first();
    if (await opt.count()) await opt.click();
    const go = page.locator('button[type="submit"]').first();
    if (await go.count()) await go.click().catch(() => {});
    await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 15000 });
  }
  await page.waitForTimeout(1200);
  return { ctx, page, errors };
}

(async () => {
  const browser = await chromium.launch();
  const nav = {};
  const access = {};

  for (const [role, user] of Object.entries(ROLES)) {
    let s;
    try { s = await signIn(browser, user, { width: 1366, height: 860 }); } catch (e) { rec(`UI-NAV-${role}`, 'Functional', 'Navigation', `${role}: sign-in through the UI`, false, e.message); continue; }
    const { page, ctx, errors } = s;
    nav[role] = (await page.locator('nav[aria-label="Primary"] a, nav[aria-label="Primary"] button').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    access[role] = {};
    for (const [p, name] of PAGES) {
      await gotoApp(page, p);
      const finalPath = new URL(page.url()).pathname;
      const body = (await page.locator('body').innerText()).slice(0, 4000);
      const denied = /not authorised|not authorized|forbidden|don.t have permission|access denied|no permission/i.test(body);
      const shell = (await page.locator('nav[aria-label="Primary"]').count()) > 0;
      access[role][p] = { finalPath, denied, rendered: shell };
    }
    rec(`UI-CON-${role}`, 'Functional', 'All pages', `${role}: no uncaught errors or console errors while visiting ${PAGES.length} pages`, errors.length === 0, [...new Set(errors)].slice(0, 4).join(' | '));
    await ctx.close();
  }

  // Role-based navigation matrix (what each role sees in the sidebar)
  fs.mkdirSync(path.resolve(__dirname, '../reports'), { recursive: true });
  const has = (role, label) => (nav[role] ?? []).some((t) => t.toLowerCase().includes(label.toLowerCase()));
  rec('RBAC-UI-001', 'RBAC', 'Navigation', 'User Management is offered to MD, Admin and PD (hierarchical: each sees only the roles below); Viewer sees neither it nor Audit Trail; Audit Trail only MD/Admin', has('MD', 'User Management') && has('Admin', 'User Management') && has('PD', 'User Management') && !has('Viewer', 'User Management') && !has('Viewer', 'Audit') && !has('PD', 'Audit') && has('MD', 'Audit') && has('Admin', 'Audit'), JSON.stringify(Object.fromEntries(Object.entries(nav).map(([r, l]) => [r, l.length]))));
  rec('RBAC-UI-002', 'RBAC', 'Navigation', 'Divisions page is not offered to PD (their scope is one division)', !has('PD', 'Divisions') && has('MD', 'Divisions'), `PD sees: ${(nav.PD ?? []).join(', ')}`);
  for (const role of ['PD', 'Viewer']) {
    for (const p of role === 'PD' ? ['/audit'] : ['/users', '/audit']) {   // PD may open /users by design (sees Viewer accounts only — verified through the API in RBAC-USR-*)
      const a = access[role]?.[p]; if (!a) continue;
      const blocked = a.finalPath !== p || a.denied;
      rec(`RBAC-UI-${role}-${p.slice(1).toUpperCase()}`, 'RBAC', 'Direct URL', `${role} typing ${p} directly does not open the page (redirected or denied)`, blocked, `landed on ${a.finalPath}${a.denied ? ' (denied message)' : ''}`);
    }
  }

  // Typing a restricted URL straight into the address bar (a real reload). Paced to stay under the 20/min refresh limit.
  for (const role of ['PD', 'Viewer']) {
    const s2 = await signIn(browser, ROLES[role], { width: 1366, height: 860 });
    for (const p of role === 'PD' ? ['/audit'] : ['/users', '/audit']) {
      await s2.page.waitForTimeout(5000);
      await s2.page.goto(BASE + p, { waitUntil: 'domcontentloaded' });
      // Session restore on a cold dev server can take several seconds: wait for the app shell, then let any guard redirect happen.
      await s2.page.locator('nav[aria-label="Primary"]').waitFor({ timeout: 30000 }).catch(() => {});
      await s2.page.waitForTimeout(2000);
      const finalPath = new URL(s2.page.url()).pathname;
      const body = (await s2.page.locator('body').innerText()).slice(0, 3000);
      const signedIn = (await s2.page.locator('nav[aria-label="Primary"]').count()) > 0;
      const denied = /not authorised|not authorized|forbidden|don.t have permission|access denied|no permission/i.test(body);
      const openedPage = finalPath === p && signedIn && !denied;
      rec(`RBAC-URL-${role}-${p.slice(1).toUpperCase()}`, 'RBAC', 'Direct URL', `${role} typing ${p} into the address bar (reload) does not open the page, and stays signed in`, !openedPage && signedIn, `landed on ${finalPath}; app shell shown: ${signedIn}${denied ? '; denied message' : ''}`);
    }
    await s2.ctx.close();
  }

  // Timings + responsive + axe as MD
  const { ctx, page, errors } = await signIn(browser, ROLES.MD, { width: 1440, height: 900 });
  const timings = [];
  const cold = [];
  for (let i = 0; i < 3; i++) {   // spaced so the refresh limiter (20/min) is never approached
    await page.goto(BASE + '/', { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    cold.push(await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const f = performance.getEntriesByName('first-contentful-paint')[0]; const res = performance.getEntriesByType('resource'); return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), fcp: f ? Math.round(f.startTime) : null, resources: res.length, kb: Math.round(res.reduce((a, r) => a + (r.transferSize || 0), 0) / 1024) }; }));
    await page.waitForTimeout(4000);
  }
  for (const [p, name] of PAGES) {
    const reqs = []; const onReq = (r) => { if (r.url().includes('/api/')) reqs.push(r); };
    page.on('requestfinished', onReq);
    const t0 = Date.now();
    await page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, p);
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(100);
    const ready = Date.now() - t0;
    page.off('requestfinished', onReq);
    const heap = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
    timings.push({ page: name, path: p, readyMs: ready, apiCalls: reqs.length, heapMb: heap, landed: new URL(page.url()).pathname });
  }
  fs.writeFileSync(path.resolve(__dirname, '../reports/ui-cold-loads.json'), JSON.stringify(cold, null, 2));
  const worst = [...timings].sort((a, b) => b.readyMs - a.readyMs)[0];
  fs.writeFileSync(path.resolve(__dirname, '../reports/ui-timings.json'), JSON.stringify(timings, null, 2));
  rec('PERF-UI-001', 'Performance', 'All pages', 'In-app navigation to every page settles (network idle) within 3 s — dev server, single user, so a floor not a target', timings.every((t) => t.readyMs < 3000 && t.landed === t.path), `slowest ${worst.page} ${worst.readyMs} ms; median ${[...timings].map((t) => t.readyMs).sort((a, b) => a - b)[Math.floor(timings.length / 2)]} ms; bounced: ${timings.filter((t) => t.landed !== t.path).map((t) => t.page + '→' + t.landed).join(',') || 'none'}`);
  rec('PERF-UI-002', 'Performance', 'Overview', 'Cold load of Overview (dev server, unminified): first contentful paint under 2.5 s on all 3 runs', cold.every((c) => c.fcp != null && c.fcp < 2500), `FCP ${cold.map((c) => c.fcp).join('/')} ms, load ${cold.map((c) => c.load).join('/')} ms, ${cold[0].resources} resources, ${cold[0].kb} KB`);

  // Horizontal overflow at 3 viewports
  const overflow = [];
  for (const [vp, w, h] of [['desktop', 1440, 900], ['tablet', 768, 1024], ['mobile', 390, 844], ['small-mobile', 320, 640]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const [p, name] of PAGES) {
      await gotoApp(page, p);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 1) overflow.push(`${vp}:${name}(+${over}px)`);
    }
  }
  rec('RESP-UI-001', 'Responsive', 'All pages', 'No page scrolls sideways at 1440, 768, 390 or 320 px wide (tables scroll inside their own container)', overflow.length === 0, overflow.join(', ') || `${PAGES.length} pages x 4 widths`);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Zoom 200% (WCAG 1.4.4 / reflow 1.4.10) — emulate with a 720px-wide viewport
  const zoomOver = [];
  await page.setViewportSize({ width: 720, height: 450 });
  for (const [p, name] of PAGES) { await gotoApp(page, p); const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (o > 1) zoomOver.push(`${name}(+${o})`); }
  rec('RESP-UI-002', 'Responsive', 'All pages', '200 % zoom equivalent (720 px layout width) keeps pages free of sideways document scroll', zoomOver.length === 0, zoomOver.join(', ') || 'ok');
  await page.setViewportSize({ width: 1440, height: 900 });

  // axe-core WCAG 2.x A/AA scan, desktop + mobile
  if (AXE) {
    const summary = {};
    for (const [vp, w, h] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const [p, name] of PAGES) {
        await gotoApp(page, p);
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        if (new URL(page.url()).pathname !== p) { summary.__bounced = (summary.__bounced ?? 0) + 1; continue; }
        await page.addScriptTag({ content: AXE });
        const res = await page.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
        for (const v of res.violations) {
          const k = v.id;
          summary[k] ??= { id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, nodes: 0, where: new Set() };
          summary[k].nodes += v.nodes.length; summary[k].where.add(`${vp}:${name}`);
          summary[k].sample ??= v.nodes[0]?.html?.slice(0, 160);
        }
      }
    }
    const bounced = summary.__bounced ?? 0; delete summary.__bounced;
    const rows = Object.values(summary).map((x) => ({ ...x, where: [...x.where] })).sort((a, b) => ['critical', 'serious', 'moderate', 'minor'].indexOf(a.impact) - ['critical', 'serious', 'moderate', 'minor'].indexOf(b.impact));
    fs.writeFileSync(path.resolve(__dirname, '../reports/axe-violations.json'), JSON.stringify(rows, null, 2));
    const crit = rows.filter((r) => r.impact === 'critical' || r.impact === 'serious');
    rec('A11Y-AXE-001', 'Accessibility', 'All pages', `axe-core ${require(path.dirname(process.env.QA_AXE_PATH) + '/package.json').version} (WCAG 2.1 A/AA): no critical or serious violations on any of 15 pages x 2 widths`, crit.length === 0, `${bounced ? bounced + ' page scans skipped (bounced); ' : ''}${rows.length} distinct rules violated; critical/serious: ${crit.map((r) => `${r.id}x${r.nodes}`).join(', ') || 'none'}; all: ${rows.map((r) => `${r.id}(${r.impact})x${r.nodes}`).join(', ')}`);
  } else rec('A11Y-AXE-001', 'Accessibility', 'All pages', 'axe-core scan', 'NA', 'QA_AXE_PATH not set');
  await page.setViewportSize({ width: 1440, height: 900 });

  // Keyboard: first 30 Tab stops on /projects each show a visible focus indicator and the skip/landmark structure exists
  await gotoApp(page, '/projects');
  await page.waitForTimeout(1200);
  const focusReport = [];
  await page.evaluate(() => document.body.focus());
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    focusReport.push(await page.evaluate(() => {
      const e = document.activeElement; if (!e || e === document.body) return { tag: 'body' };
      const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
      const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
      const shadow = cs.boxShadow && cs.boxShadow !== 'none';
      return { tag: e.tagName, name: (e.getAttribute('aria-label') || e.innerText || e.getAttribute('title') || '').trim().slice(0, 30), visible: r.width > 0 && r.height > 0, indicator: outline || shadow };
    }));
  }
  const noIndicator = focusReport.filter((f) => f.tag !== 'body' && f.visible && !f.indicator);
  const unnamed = focusReport.filter((f) => ['BUTTON', 'A'].includes(f.tag) && !f.name);
  rec('A11Y-KBD-001', 'Accessibility', 'Projects', 'First 30 keyboard Tab stops on Projects all show a visible focus indicator', noIndicator.length === 0, noIndicator.slice(0, 4).map((f) => `${f.tag}:${f.name}`).join('; ') || 'all visible');
  rec('A11Y-KBD-002', 'Accessibility', 'Projects', 'Every button/link reached by Tab has an accessible name', unnamed.length === 0, `${unnamed.length} unnamed of ${focusReport.length}`);
  const doc = await page.evaluate(() => ({ lang: document.documentElement.lang, title: document.title, h1: document.querySelectorAll('h1').length, main: document.querySelectorAll('main, [role=main]').length, imgNoAlt: [...document.images].filter((i) => !i.hasAttribute('alt')).length, inputsNoLabel: [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter((i) => !i.labels?.length && !i.getAttribute('aria-label') && !i.getAttribute('aria-labelledby') && !i.getAttribute('title')).length }));
  rec('A11Y-DOC-001', 'Accessibility', 'Projects', 'Document has lang, a title, one main landmark, alt on every image and a name on every form control', !!doc.lang && !!doc.title && doc.main >= 1 && doc.imgNoAlt === 0 && doc.inputsNoLabel === 0, JSON.stringify(doc));

  // Print stylesheet / export controls present on Projects
  const exp = await page.getByRole('button', { name: /export|download/i }).count();
  rec('UI-EXP-001', 'Functional', 'Reports', 'Projects page offers an export control', exp > 0, `${exp} export/download button(s)`);
  rec('UI-CON-MD2', 'Functional', 'All pages', 'MD: no console errors during timing, overflow and accessibility passes', errors.length === 0, [...new Set(errors)].slice(0, 4).join(' | '));
  await ctx.close();
  await browser.close();

  fs.writeFileSync(path.resolve(__dirname, '../reports/ui-qa-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), target: BASE, nav, access, results }, null, 2));
  const c = (s) => results.filter((r) => r.status === s).length;
  console.log(`\n${results.length} checks: ${c('PASS')} PASS, ${c('FAIL')} FAIL, ${c('N/A')} N/A`);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(1); });
