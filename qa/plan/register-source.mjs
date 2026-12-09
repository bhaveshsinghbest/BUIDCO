/**
 * BUIDCo master test-case register — SOURCE.
 *
 * One row per planned test case. `ev` ties a row to evidence:
 *   'R:<id>'    a result id produced by qa/scripts/api-qa.mjs or ui-qa.cjs (qa/reports/*.json)
 *   'S:<key>'   a suite result recorded by hand in qa/plan/suite-results.json (with a log file)
 *   'X'         needs an external party (auditor / department) — reported Pending, never Pass
 *   null        planned, not executed in this pass — reported Not Run
 * qa/scripts/build-register.mjs merges evidence into qa/reports/test-register.csv. A row can
 * only be Pass/Fail when evidence exists; nothing is defaulted to Pass.
 *
 * auto: A-exist = automated, already in the repo · A-new = automated, added under qa/ ·
 *       A-todo = automatable, script not written yet · M = manual · E = external.
 */
export const CATEGORIES = [
  [1, 'Unit'], [2, 'Integration'], [3, 'Functional'], [4, 'System'], [5, 'End-to-End'], [6, 'Smoke'], [7, 'Sanity'], [8, 'Regression'],
  [9, 'API'], [10, 'Database'], [11, 'Data validation & reports'], [12, 'Error handling'],
  [13, 'Performance'], [14, 'Load'], [15, 'Stress'], [16, 'Scalability'], [17, 'Endurance / soak'],
  [18, 'Browser compatibility'], [19, 'Responsive'], [20, 'Usability'], [21, 'Accessibility'], [22, 'UI'],
  [23, 'RBAC'], [24, 'Localization'], [25, 'UI / business data validation'], [26, 'Exploratory'],
  [27, 'UAT'], [28, 'Deployment & configuration'], [29, 'Backup & recovery'], [30, 'Interoperability'],
  ['SEC', 'Security (Task 2 — counted outside the 30)'],
];

const rows = [];
const c = (id, cat, mod, scenario, expected, sev, auto, ev = null, req = '') => rows.push({ id, cat, mod, scenario, expected, sev, auto, ev, req });
const M = ['Overview', 'Sectors', 'Schemes', 'Projects', 'Divisions', 'CoS / EoT', 'Management Action', 'Outstanding Gaps', 'Pre-Monsoon Prep', 'Funds Flow & UC', 'MoM', 'O&M', 'Audit Trail', 'User Management', 'Input Sheet', 'Pre-Tender Dashboard', 'Tender Dashboard', 'MD briefing'];

/* Pagination pass (bhaveshTask.md, 09-Dec) */
c('PAG-API-001', 3, 'Pagination (API)', 'Projects: offset walk at page sizes 10/25/50/100 returns the same ordered set as the cursor walk (no dup, no skip)', 'As stated', 'Medium', 'A-new', 'R:PAG-API-001', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-002', 3, 'Pagination (API)', 'Projects: total equals the real row count and is stable across pages', 'As stated', 'Medium', 'A-new', 'R:PAG-API-002', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-003', 3, 'Pagination (API)', 'Projects: last page is the short remainder; page sizes sum to the total', 'As stated', 'Medium', 'A-new', 'R:PAG-API-003', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-004', 3, 'Pagination (API)', 'Projects: an offset past the end returns an empty page with the same total (no error)', 'As stated', 'Medium', 'A-new', 'R:PAG-API-004', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-005', 3, 'Pagination (API)', 'Projects: invalid offset/limit are 400 (never 500, never silently clamped)', 'As stated', 'Medium', 'A-new', 'R:PAG-API-005', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-006', 3, 'Pagination (API)', 'Projects: cursor pages and offset pages of the same size give identical rows', 'As stated', 'Medium', 'A-new', 'R:PAG-API-006', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-010', 3, 'Pagination (API)', 'Filters: status / priority / sector / search narrow the total and every page agrees with the cursor walk', 'As stated', 'Medium', 'A-new', 'R:PAG-API-010', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-011', 3, 'Pagination (API)', 'Priority filter is applied in SQL: every returned row has that priority, and the counts partition the whole set', 'As stated', 'Medium', 'A-new', 'R:PAG-API-011', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-012', 3, 'Pagination (API)', 'Filter with no match: empty items, total 0', 'As stated', 'Medium', 'A-new', 'R:PAG-API-012', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-013', 3, 'Pagination (API)', 'Division-locked PD: total equals what the PD can actually reach, and offset pages never leak other divisions', 'As stated', 'Medium', 'A-new', 'R:PAG-API-013', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-014', 3, 'Pagination (API)', 'Scope: tender and tender-archive lists page consistently with totals', 'As stated', 'Medium', 'A-new', 'R:PAG-API-014', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-020', 3, 'Pagination (API)', 'CoS/EoT: offset walk at 10/25/100 covers total exactly once; total accurate; last page short', 'As stated', 'Medium', 'A-new', 'R:PAG-API-020', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-021', 3, 'Pagination (API)', 'CoS/EoT: offset past the end is empty with the true total; nextOffset null on the last page', 'As stated', 'Medium', 'A-new', 'R:PAG-API-021', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-022', 3, 'Pagination (API)', 'CoS/EoT: PD total is limited to the PD’s division and matches the PD’s own walk', 'As stated', 'Medium', 'A-new', 'R:PAG-API-022', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-030', 3, 'Pagination (API)', 'Audit trail: cursor walk at 10/25/100 returns the same rows with no duplicate or skip', 'As stated', 'Medium', 'A-new', 'R:PAG-API-030', 'bhaveshTask.md 09-Dec pagination');
c('PAG-API-031', 3, 'Pagination (API)', 'Minutes of Meeting: cursor walk at 10/50/100 is identical and duplicate-free', 'As stated', 'Medium', 'A-new', 'R:PAG-API-031', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-001', 3, 'Pagination (UI)', 'Projects page 1: 50 rows numbered 1–50, status "Showing 1–50 of 125"', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-001', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-002', 3, 'Pagination (UI)', 'Projects page 1: First and Previous disabled, Next and Last enabled', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-002', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-003', 3, 'Pagination (UI)', 'Projects page 2 continues at 51 and ends at 100 (the reported defect was 1–47 on page 2)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-003', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-004', 3, 'Pagination (UI)', 'Projects last (incomplete) page: 25 rows numbered 101–125; Next/Last disabled', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-004', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-005', 3, 'Pagination (UI)', 'Projects: rows across the 3 pages are exactly the API order — none duplicated, none skipped', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-005', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-006', 3, 'Pagination (UI)', 'Projects: Previous → page 2, First → page 1, Last → final page', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-006', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-007', 3, 'Pagination (UI)', 'Projects: rows per page 25 → 5 pages, page 1 = 1–25', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-007', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-008', 3, 'Pagination (UI)', 'Projects: size 25 last page = 25 rows numbered 101–125', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-008', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-009', 3, 'Pagination (UI)', 'Projects: changing size while on the last page returns to page 1 (100 rows, 2 pages)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-009', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-010', 3, 'Pagination (UI)', 'Projects: sorting a column on page 2 keeps S.No. 51–100 and the same 50 rows', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-010', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-011', 3, 'Pagination (UI)', 'Projects: applying a filter while on page 2 returns to page 1 and the total becomes the filtered count (6)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-011', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-012', 3, 'Pagination (UI)', 'Projects: filtered rows are exactly the API filtered set (sort from the previous step still applies)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-012', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-013', 3, 'Pagination (UI)', 'Projects: priority filter counts all pages (30 High-priority across the register, not just the first page)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-013', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-014', 3, 'Pagination (UI)', 'Projects: a search with no match shows the empty state, "No projects" and disabled pager', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-014', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-020', 3, 'Pagination (UI)', 'CoS/EoT page 1: 25 rows numbered 1–25, "Showing 1–25 of 36"', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-020', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-021', 3, 'Pagination (UI)', 'CoS/EoT page 2 continues at 26 and ends at 36 (11 rows); Next/Last disabled', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-021', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-022', 3, 'Pagination (UI)', 'CoS/EoT: First returns to 1, Last jumps to the final page', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-022', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-030', 3, 'Pagination (UI)', 'Audit trail: row range advances 1–25 → 26–50 and Previous returns to 1–25', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-030', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-040', 3, 'Pagination (UI)', 'Pager fits at 768px (no page overflow, no clipped buttons)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-040', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-041', 3, 'Pagination (UI)', 'Pager fits at 390px (no page overflow, no clipped buttons)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-041', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-042', 3, 'Pagination (UI)', 'Pager fits at 320px (no page overflow, no clipped buttons)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-042', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-050', 3, 'Pagination (UI)', 'No console errors or uncaught exceptions during the whole run', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-050', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-060', 3, 'Pagination (pickers)', 'Add Action: project picker offers all 125 projects (was capped at 100)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-060', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-061', 3, 'Pagination (pickers)', 'MoM list header counts every meeting (API has 12)', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-061', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-062', 3, 'Pagination (pickers)', 'MoM form: project picker offers all 125 projects', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-062', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UI-070', 3, 'Pagination (pickers)', 'No console errors or uncaught exceptions', 'As stated', 'Medium', 'A-new', 'R:UI-PAG-070', 'bhaveshTask.md 09-Dec pagination');
c('PAG-UNIT-001', 1, 'Pagination', 'Pagination maths, Pager component and the Projects page (numbering, Next/Prev/First/Last, size change, filter reset, empty and exact-multiple pages) — 19 new unit/component tests', 'All pass', 'Medium', 'A-new', 'S:pag-unit', 'QA-46');
c('PAG-GAP-001', 3, 'Pagination', 'Column filters (Projects, CoS/EoT) narrow the visible page only; they do not search the other pages', 'Decision needed: keep page-local or move to the server', 'Medium', 'A-todo', null, 'OBS-06');
c('PAG-GAP-002', 3, 'Pagination', 'Audit Trail: no total count or Last button (cursor API without total)', 'Decision needed: add a total to the audit endpoint', 'Low', 'A-todo', null, 'OBS-07');
c('PAG-GAP-003', 3, 'Pagination', 'Tender, Pre-Tender, Funds & UC, O&M, PBG, User Management, Schemes, Sectors, Divisions: render every row, no pagination by design — verified the backends apply no hidden row limit', 'No truncation', 'Medium', 'A-new', 'S:pag-unit', 'PAG-GAP-003');

/* 1 Unit */
c('UNIT-BE-001', 1, 'Backend', 'All backend unit + route tests (validators, passwords, tokens, OTP, rate limit, ids, funds/UC maths, Pre-Tender stages, Hindi search, env, config)', 'All pass', 'High', 'A-exist', 'S:be-unit', 'backend/src/**/*.test.ts');
c('UNIT-FE-001', 1, 'Frontend', 'All frontend unit + component tests (hooks, formatters, tables, dialogs, Back navigation)', 'All pass', 'High', 'A-exist', 'S:fe-unit', 'frontend/src/**/*.test.tsx');
c('UNIT-BE-002', 1, 'Backend', 'Passwords: bcrypt hash/verify, unknown-user check takes comparable time (timing-safe)', 'Pass under full-suite load', 'Medium', 'A-exist', 'S:be-unit', 'QA-37');
c('UNIT-FE-002', 1, 'Frontend', 'ProgressBar exposes an accessible name and clamped value', 'Pass', 'Low', 'A-new', 'S:fe-unit', 'QA-38');
c('UNIT-BE-003', 1, 'Backend', 'API responses carry Cache-Control: no-store (success, 401, 404)', 'Pass', 'Low', 'A-new', 'S:be-unit', 'QA-36');
c('UNIT-BE-004', 1, 'Backend', 'Business-rule coverage gap: delay maths, PBG/insurance expiry buckets, CoS/EoT variation %, KPI SQL views have no direct unit tests (only via data checks)', 'Add unit tests once formulas are approved', 'Medium', 'A-todo', null, 'Task 5.3');

/* 2 Integration */
c('INT-001', 2, 'Auth', 'Express + auth service + DB: login, refresh rotation, logout, reuse detection', 'As specified', 'High', 'A-new', 'R:SEC-SES-005', 'routes/auth.ts');
c('INT-002', 2, 'Projects', 'Frontend → API → PostgreSQL: Overview KPIs equal the project list', 'Equal', 'High', 'A-new', 'R:DATA-KPI-001');
c('INT-003', 2, 'Funds & UC', 'API funds rows consistent (paid ≤ received ≤ released ≤ sanctioned)', 'No impossible balances', 'High', 'A-new', 'R:DATA-FND-001');
c('INT-004', 2, 'Files', 'Signed-link photo / Pre-Tender document download through the API', 'Served with private max-age, not no-store', 'Medium', 'A-exist', 'S:be-unit', 'routes/geoPhotoFiles.test.ts');

/* 3 Functional — per module */
for (const m of M) c(`FUNC-${m.replace(/\W+/g, '').toUpperCase().slice(0, 8)}-001`, 3, m, `${m}: page renders for an authorised role with no console or uncaught errors`, 'Renders, no errors', 'High', 'A-new', 'R:UI-CON-MD', 'ui-qa');
c('FUNC-BACK-001', 3, 'Navigation', 'Back button on every page except Overview; steps sections then previous page; fallback to parent/Overview', 'As designed', 'Medium', 'A-new', 'S:back-nav', 'bhaveshTask (previous): Back button');
c('FUNC-BACK-002', 3, 'Dialogs', 'Back in project profile, fund card, CoS dialog, MD briefing, Tender/Pre-Tender panels returns one level without closing the module', 'As designed', 'Medium', 'A-new', 'S:back-nav');
c('FUNC-CRUD-001', 3, 'Projects', 'Create / edit / delete a project through the UI (MD) incl. validation messages', 'Saved, audited, listed', 'High', 'A-todo', null, 'ZZ-QA records only');
c('FUNC-CRUD-002', 3, 'Input Sheet', 'Fill every Input Sheet section for a project, save, reload, values persist', 'Persist', 'High', 'A-todo', null);
c('FUNC-CRUD-003', 3, 'CoS / EoT', 'Add, edit, delete a CoS/EoT record; cost variation % recalculates', 'Correct', 'High', 'A-todo', null);
c('FUNC-CRUD-004', 3, 'Funds & UC', 'Add / edit / delete a funds entry; balances and UC status recalculate', 'Correct', 'High', 'A-todo', null);
c('FUNC-CRUD-005', 3, 'User Management', 'Create, edit, deactivate, delete users within the role hierarchy; permission switches take effect on next request', 'Correct', 'High', 'A-todo', null);
c('FUNC-CRUD-006', 3, 'Tender Dashboard', 'Transfer pre-tender → tender, archive, re-tender; counts and stage cards update', 'Correct', 'High', 'A-todo', null, 'tender-mmsvy-archive');
c('FUNC-CRUD-007', 3, 'MoM / Mgmt Action / Pre-Monsoon', 'Create, edit, delete MoM, action points, management actions, pre-monsoon items', 'Correct', 'Medium', 'A-todo', null);
c('FUNC-FILT-001', 3, 'All tables', 'Column filters, sort, pagination and search on every list (Projects, Schemes drill, Tender, Pre-Tender, CoS, Audit, Users)', 'Correct subsets / order', 'Medium', 'A-todo', null, 'QA-29 pending decision');
c('FUNC-EXP-001', 3, 'Reports', 'Projects page offers Excel / PDF / PowerPoint export', 'Control present', 'Medium', 'A-new', 'R:UI-EXP-001');
c('FUNC-EXP-002', 3, 'Reports', 'Exported Excel/PDF/PPTX contents equal the on-screen rows and the database', 'Equal', 'High', 'A-todo', null);
c('FUNC-IMP-001', 3, 'Projects', 'Bulk import (Excel) accepts valid rows, rejects invalid with row-level messages', 'Correct', 'Medium', 'A-todo', null);

/* 4 System / 5 E2E / 6 Smoke / 7 Sanity / 8 Regression */
c('SYS-001', 4, 'Whole system', 'Fresh database → migrations → seed → API → built frontend runs as one system', 'Boots and serves', 'High', 'A-new', 'S:migrations');
c('SYS-002', 4, 'Whole system', 'Production bundle (vite build) served and used end-to-end against the API', 'Works', 'High', 'A-new', 'R:PERF-UI-002');
c('E2E-001', 5, 'Journey', 'Sign in (each role) → navigate all modules → sign out', 'No errors; role-correct menu', 'High', 'A-new', 'R:UI-CON-Admin');
c('E2E-002', 5, 'Journey', 'Existing Playwright audit scenarios (create/CRUD/expiry/import/cleanup, tender, funds, roles, Hindi)', 'Pass on scratch DB', 'High', 'A-exist', null, 'frontend/e2e/audit/*');
c('E2E-003', 5, 'Journey', 'Sign-in page in Chromium, Firefox, WebKit, Edge (13 tests each, mocked API)', 'All pass', 'High', 'A-exist', 'S:e2e-login');
c('SMK-001', 6, 'API', 'Health endpoint answers 200', '200', 'Critical', 'A-new', 'R:SMK-API-001');
c('SMK-002', 6, 'Auth', 'All four roles can sign in with the correct role', 'Pass', 'Critical', 'A-new', 'R:SMK-API-002');
c('SMK-003', 6, 'Build', 'Backend + frontend build, lint, type-check', 'Exit 0', 'Critical', 'A-new', 'S:build');
c('SAN-001', 7, 'QA-36', 'Sanity: no-store header present in the running API after the fix', 'Header present', 'Low', 'A-new', 'R:SEC-HDR-002');
c('SAN-002', 7, 'QA-38', 'Sanity: axe no longer reports aria-valid-attr-value / aria-progressbar-name', 'Gone', 'Medium', 'A-new', 'S:axe-fix');
c('SAN-003', 7, 'QA-39', 'Sanity: Projects page no longer overflows at 320 px', 'No overflow', 'Low', 'A-new', 'R:RESP-UI-001');
c('REG-001', 8, 'All', 'Full backend + frontend unit suites after every fix this pass', 'No new failures', 'High', 'A-new', 'S:be-unit');
c('REG-002', 8, 'All', 'API/security/data suite re-run after fixes', 'No regressions', 'High', 'A-new', 'R:SMK-API-002');
c('REG-003', 8, 'All', 'Browser suite re-run on dev server and on production bundle after fixes', 'No regressions', 'High', 'A-new', 'R:UI-CON-MD2');

/* 9 API */
for (const [id, t, ev] of [
  ['API-AUTH-001', 'Missing/invalid token → 401 on all 17 protected GET endpoints', 'R:SEC-AUTH-003'],
  ['API-AUTH-002', 'Missing token → 401 on 11 write endpoints', 'R:SEC-AUTH-004'],
  ['API-AUTH-003', 'Forged / tampered / alg=none JWT rejected', 'R:SEC-AUTH-005'],
  ['API-VAL-001', 'Bad ids, paging, filters → 400/404, never 5xx', 'R:ERR-API-004'],
  ['API-VAL-002', 'Malformed JSON → 400 standard shape', 'R:ERR-API-001'],
  ['API-VAL-003', 'Body > 1 MB → 413', 'R:ERR-API-002'],
  ['API-VAL-004', 'Unknown route 404; wrong method no 5xx', 'R:ERR-API-003'],
]) c(id, 9, 'API', t, 'As stated', 'High', 'A-new', ev);
c('API-COV-001', 9, 'API', 'Every one of ~96 endpoints × method × status code × schema, incl. auth, MoM, pre-tender, geo-photos, uploads, milestones', 'Documented per endpoint', 'High', 'A-todo', null, 'Postman/Newman or Supertest suite recommended (needs approval)');

/* 10 Database */
c('DB-001', 10, 'Migrations', 'All 25 migration files (0000–0025) apply to an empty database; second run is a no-op', 'Exit 0, idempotent', 'Critical', 'A-new', 'S:migrations');
c('DB-002', 10, 'Migrations', 'Fresh-install schema equals the demo database (columns, constraints, indexes, views, functions)', 'Identical', 'Critical', 'A-new', 'S:migrations');
c('DB-003', 10, 'Constraints', 'Foreign keys / unique / check constraints reject bad data (duplicate username, orphan child rows)', 'Rejected', 'High', 'A-todo', null);
c('DB-004', 10, 'Transactions', 'Multi-table writes (project + schemes + audit) roll back on failure', 'Atomic', 'High', 'A-todo', null);
c('DB-005', 10, 'Cascades', 'Scheme/sector delete cascades only on throwaway ZZ-QA records (never real data)', 'As designed', 'High', 'M', null, 'lookup-delete-cascades');
c('DB-006', 10, 'Indexes', 'Slow-query review with EXPLAIN on project list/search at 10k+ rows (migration 0025)', 'Index use', 'Medium', 'A-todo', null);

/* 11 Data validation & reports */
for (const [id, t, ev] of [
  ['DATA-001', 'Overview total = portfolio project count', 'R:DATA-KPI-001'],
  ['DATA-002', 'Status tiles sum to total and match list', 'R:DATA-KPI-002'],
  ['DATA-003', 'Total AA = Σ project AA', 'R:DATA-KPI-003'],
  ['DATA-004', 'Total agreement = Σ agreement', 'R:DATA-KPI-004'],
  ['DATA-005', 'Financial utilisation % = financial ÷ AA (formula as implemented; owner to confirm base)', 'R:DATA-KPI-005'],
  ['DATA-006', 'Status donut equals tiles', 'R:DATA-KPI-006'],
  ['DATA-007', 'Sector summary adds up', 'R:DATA-SEC-001'],
  ['DATA-008', 'Scheme summary per scheme matches list (127 links vs 125 projects: multi-scheme projects)', 'R:DATA-SCH-001'],
  ['DATA-009', 'Division summary adds up; completion rate correct', 'R:DATA-DIV-001'],
  ['DATA-010', 'Progress within 0–100, amounts ≥ 0', 'R:DATA-PRJ-001'],
  ['DATA-011', 'Completed = 100 %, Not Started = 0 %', 'R:DATA-PRJ-002'],
  ['DATA-012', 'Date fields valid ISO dates', 'R:DATA-FRM-001'],
]) c(id, 11, 'Overview / lists', t, 'As stated', 'High', 'A-new', ev, 'Task 5.3 — formulas verified against code, not against approved rules');
c('DATA-013', 11, 'Reports', 'PDF / Excel / PPTX exports equal DB records (totals, filters, columns)', 'Equal', 'High', 'A-todo', null);
c('DATA-014', 11, 'Overview', 'Date filters and date-dependent KPIs (delay days, expiry buckets) tested before and after 17:30 IST', 'Stable', 'High', 'A-todo', null, 'QA-35 lesson');

/* 12 Error handling */
c('ERR-001', 12, 'API', 'Invalid input / missing fields / bad JSON / oversized body', 'Clean 4xx', 'High', 'A-new', 'R:ERR-API-001');
c('ERR-002', 12, 'API', 'No stack traces or paths in error responses', 'None', 'High', 'A-new', 'R:SEC-HDR-003');
c('ERR-003', 12, 'Frontend', 'API unreachable / 500 / bodyless 500 messages on the sign-in page', 'Clear message', 'Medium', 'A-exist', 'S:e2e-login');
c('ERR-004', 12, 'Frontend', 'Network drop mid-workflow, API 5xx on save, token expiry during an edit', 'Clear message, no data loss', 'High', 'A-todo', null);
c('ERR-005', 12, 'Database', 'Database down / slow: API answers 503 and recovers', 'Graceful', 'High', 'A-todo', null);

/* 13–17 Performance */
c('PERF-001', 13, 'Frontend', 'Cold load of Overview on the production bundle', 'FCP < 2.5 s', 'Medium', 'A-new', 'R:PERF-UI-002');
c('PERF-002', 13, 'Frontend', 'In-app navigation to each of 15 pages settles quickly', '< 3 s', 'Medium', 'A-new', 'R:PERF-UI-001');
c('PERF-003', 13, 'Build', 'Bundle size and source maps (3.4 MB JS / ~1 MB gzip; no maps)', 'Recorded; no maps', 'Medium', 'A-new', 'S:bundle');
c('PERF-004', 13, 'API', 'API latency p50/p95/p99 per endpoint under single user', 'Recorded', 'Medium', 'A-new', 'S:load');
c('PERF-005', 13, 'Reports', 'Report/export generation time at 100/1000 rows', 'Recorded', 'Medium', 'A-todo', null);
c('PERF-006', 13, 'Database', 'Slow-query log review', 'Recorded', 'Medium', 'A-todo', null);
c('PERF-007', 13, 'Targets', 'Agreed performance targets with the project owner', 'Targets signed off', 'Medium', 'E', 'X', 'Task 3: targets must come from the owner');
c('LOAD-001', 14, 'API', 'Read mix (7 endpoints, 13-slot rotation) at 10, 25, 50, 100 concurrent connections, 20 s each', 'Zero errors; latency recorded (no targets agreed)', 'High', 'A-new', 'S:load');
c('STRESS-001', 15, 'API', 'Beyond capacity: 200 and 400 connections, then recovery at 10', 'Limits and recovery recorded', 'High', 'A-new', 'S:stress');
c('SOAK-001', 17, 'API', '3-minute sustained 25-connection run (a few hours are required for a true soak)', 'No errors; memory flat', 'High', 'A-new', 'S:soak');
c('SOAK-002', 17, 'API', 'Multi-hour endurance run: memory growth, DB connection exhaustion', 'Stable', 'High', 'A-todo', null, 'Needs a dedicated staging host and hours');
c('LOAD-002', 14, 'Hosting', 'Load against the real hosting target (Render/Neon or NIC server)', 'Within agreed targets', 'High', 'E', 'X', 'Never against production; needs staging');
c('SCALE-001', 16, 'Database', 'Behaviour at 10×/100× projects, tenders, audit rows (generate synthetic data, rerun load + EXPLAIN)', 'Recorded', 'High', 'A-todo', null);

/* 18–22 UI */
c('COMP-001', 18, 'Browsers', 'Sign-in page flow in Chromium, Firefox, WebKit (Safari engine), Edge', 'Same behaviour', 'High', 'A-exist', 'S:e2e-login');
c('COMP-002', 18, 'Browsers', 'Full app (all pages) in Firefox / WebKit / Edge, not only the sign-in page', 'No JS errors / layout breaks', 'Medium', 'A-todo', null, 'Existing config scopes non-Chromium to login.spec only');
c('COMP-003', 18, 'Browsers', 'Supported browser versions stated and tested (min versions)', 'Documented', 'Low', 'M', null);
c('RESP-001', 19, 'All pages', 'No sideways document scroll at 1440 / 768 / 390 / 320 px', 'None', 'Medium', 'A-new', 'R:RESP-UI-001');
c('RESP-002', 19, 'All pages', '200 % zoom equivalent keeps pages usable', 'None', 'Medium', 'A-new', 'R:RESP-UI-002');
c('RESP-003', 19, 'Dialogs', 'Dialog headers (profile, fund card, CoS, MD briefing) fit 390 px', 'Fit', 'Medium', 'A-new', 'S:back-nav');
c('RESP-004', 19, 'Devices', 'Real tablet / phone devices and landscape', 'Usable', 'Low', 'M', null);
c('USAB-001', 20, 'Navigation', 'Sidebar, Overview, Back button, project dialogs are discoverable and consistent', 'Consistent', 'Medium', 'M', null, 'needs departmental officers');
c('USAB-002', 20, 'Forms', 'Data-entry workflows, validation messages and success toasts for officers', 'Clear', 'Medium', 'M', 'X');
c('A11Y-001', 21, 'All pages', 'axe-core WCAG 2.1 A/AA: no critical/serious issues (15 pages × 2 widths)', 'None', 'High', 'A-new', 'R:A11Y-AXE-001', 'GIGW / WCAG');
c('A11Y-002', 21, 'Keyboard', 'First 30 Tab stops on Projects show a focus indicator', 'Visible', 'High', 'A-new', 'R:A11Y-KBD-001');
c('A11Y-003', 21, 'Keyboard', 'Every control reached by Tab has an accessible name', 'Named', 'High', 'A-new', 'R:A11Y-KBD-002');
c('A11Y-004', 21, 'Document', 'lang, title, one main landmark, alt text, form labels', 'Present', 'High', 'A-new', 'R:A11Y-DOC-001');
c('A11Y-005', 21, 'Screen reader', 'NVDA / JAWS pass over key workflows', 'Usable', 'High', 'M', null, 'manual with assistive technology');
c('A11Y-006', 21, 'GIGW', 'Formal GIGW 3.0 audit', 'Certified', 'High', 'E', 'X', 'STQC / authorised auditor');
c('UI-001', 22, 'All pages', 'Consistent typography, spacing, button alignment, icons, sidebar, dialogs (visual review incl. screenshots)', 'Consistent', 'Low', 'M', null, 'screenshots in qa/evidence');
c('UI-002', 22, 'Dialogs', 'Back button placement/styling consistent across profile, fund card, CoS, MD briefing, panels', 'Consistent', 'Low', 'A-new', 'S:back-nav');
c('UI-003', 22, 'States', 'Empty / loading / error states on every page', 'Present', 'Low', 'A-todo', null);

/* 23 RBAC */
for (const [id, t, ev] of [
  ['RBAC-001', 'Audit trail MD/Admin only', 'R:RBAC-AUD-001'], ['RBAC-002', 'Users list MD/Admin/PD; Viewer blocked', 'R:RBAC-USR-001'],
  ['RBAC-003', 'User create blocked for PD/Viewer', 'R:RBAC-USR-002'], ['RBAC-004', 'User delete scoped by hierarchy', 'R:RBAC-USR-003'],
  ['RBAC-005', 'Lookup create writers only', 'R:RBAC-LKP-001'], ['RBAC-006', 'Scheme create writers only', 'R:RBAC-LKP-002'],
  ['RBAC-007', 'Cascading scheme/sector delete MD only', 'R:RBAC-LKP-003'], ['RBAC-008', 'Project create/update/delete honour per-account switches', 'R:RBAC-PRJ-001'],
  ['RBAC-009', 'Funds / MoM / Pre-monsoon writes blocked for PD & Viewer', 'R:RBAC-FND-001'], ['RBAC-010', 'CoS/EoT, management action, milestone writes blocked for Viewer', 'R:RBAC-SUB-001'],
  ['RBAC-011', 'PD sees only own division (list)', 'R:RBAC-PD-001'], ['RBAC-012', 'PD cannot open another division’s project by id', 'R:RBAC-PD-002'],
  ['RBAC-013', 'PD KPIs scoped', 'R:RBAC-PD-003'], ['RBAC-014', 'Sidebar per role', 'R:RBAC-UI-001'], ['RBAC-015', 'Divisions hidden from PD', 'R:RBAC-UI-002'],
  ['RBAC-016', 'Viewer cannot open /users or /audit by typed URL', 'R:RBAC-URL-Viewer-USERS'], ['RBAC-017', 'PD cannot open /audit by typed URL', 'R:RBAC-URL-PD-AUDIT'],
]) c(id, 23, 'Access control', t, 'As stated', 'Critical', 'A-new', ev, 'middleware/auth.ts');
c('RBAC-018', 23, 'Geo photos', 'Observation: any signed-in role (incl. Viewer) can add geo-photo URLs — documented as intentional', 'Owner confirms', 'Low', 'A-new', 'R:RBAC-GEO-001');
c('RBAC-019', 23, 'Financial records', 'No role below Admin can change funds, CoS/EoT or tender records through any API route (full endpoint sweep)', 'Blocked', 'Critical', 'A-todo', null);

/* 24 Localization */
c('LOC-001', 24, 'Hindi search', 'Devanagari / transliterated search returns the right projects (existing Hindi search suites)', 'Correct', 'Medium', 'A-exist', null, 'frontend/e2e/hindi-search.audit.spec.ts + backend hindiSearch tests');
c('LOC-002', 24, 'Hindi rendering', 'Hindi project names/remarks render, wrap and print correctly (screen, PDF, Excel)', 'Correct', 'Medium', 'A-todo', null);
c('LOC-003', 24, 'Formats', 'Date (DD Mon YYYY), ₹ Cr and number formats consistent; Indian grouping where required', 'Consistent', 'Medium', 'A-todo', null);
c('LOC-004', 24, 'Language', 'Whether a Hindi/English UI switch is required (none is implemented)', 'Owner decision', 'Low', 'E', 'X', 'Missing requirement — ask');

/* 25 Business data */
c('BIZ-001', 25, 'KPIs', 'AA, agreement, physical %, financial %, status, delay, closing balance, UC overdue, CoS/EoT variation, PBG/insurance expiry — verified against APPROVED business rules', 'Matches rules', 'Critical', 'E', 'X', 'No approved rule document supplied; code-vs-DB consistency only (DATA-*)');
c('BIZ-002', 25, 'Funds', 'Closing balance = Opening + Received − Paid; UC overdue date logic', 'Correct', 'High', 'A-todo', null, 'fundsUc.test.ts covers maths');
c('BIZ-003', 25, 'PBG/Insurance', 'Expiry alert buckets (30/60/90 days) and dashboard counts', 'Correct', 'High', 'A-todo', null);

/* 26 Exploratory */
c('EXPL-001', 26, 'Navigation', 'Open/close dialogs repeatedly, switch modules, browser back/forward, refresh mid-workflow', 'No stuck state', 'Medium', 'M', 'S:back-nav', 'Partly covered by Back-button browser checks');
c('EXPL-002', 26, 'Input', 'Boundary and invalid values in every form (very long text, negative amounts, past dates, emoji, Hindi, HTML)', 'Rejected/escaped', 'Medium', 'M', null);
c('EXPL-003', 26, 'Static', 'No raw-HTML rendering anywhere (XSS surface)', 'None', 'High', 'A-new', 'R:SEC-XSS-001');

/* 27 UAT */
for (const [id, t] of [['UAT-001', 'Project monitoring workflow'], ['UAT-002', 'Tender tracking workflow'], ['UAT-003', 'Financial monitoring & Funds/UC'], ['UAT-004', 'CoS/EoT'], ['UAT-005', 'PBG & insurance tracking'], ['UAT-006', 'Reports & KPIs'], ['UAT-007', 'Role-specific access']])
  c(id, 27, 'UAT', `${t} — scenarios and expected results for BUIDCo/UDHD representatives`, 'Authorised approval recorded', 'High', 'E', 'X', 'Cannot be simulated or claimed by QA');

/* 28 Deployment */
c('DEPLOY-001', 28, 'Build', 'Backend and frontend production builds', 'Succeed', 'Critical', 'A-new', 'S:build');
c('DEPLOY-002', 28, 'Bundle', 'No source maps, secrets or connection strings in the shipped frontend', 'None', 'High', 'A-new', 'S:bundle');
c('DEPLOY-003', 28, 'Config', 'Environment validation (env.test), NODE_ENV required, demo accounts blocked in production', 'Enforced', 'High', 'A-exist', 'S:be-unit');
c('DEPLOY-004', 28, 'Headers', 'Security headers on the API (helmet, Permissions-Policy, no-store)', 'Present', 'High', 'A-new', 'R:SEC-HDR-001');
c('DEPLOY-005', 28, 'CORS', 'Allowed origin echoed; foreign origin refused', 'As stated', 'High', 'A-new', 'R:SEC-CORS-001');
c('DEPLOY-006', 28, 'Hosting', 'Actual target hosting (Render/Neon/Vercel or NIC): HTTPS, HSTS, TLS, headers on the static host (CSP absent), logging, Secure cookie', 'Verified on target', 'Critical', 'E', 'X', 'Needs the real target; production not touched');
c('DEPLOY-007', 28, 'Frontend host', 'Vercel static headers: X-Frame-Options, nosniff, Referrer-Policy present; no CSP / HSTS configured explicitly', 'CSP decision open', 'Medium', 'M', null, 'QA CSP open item');

/* 29 Backup & recovery */
c('BKP-001', 29, 'Backup', 'pg_dump -Fc of the demo database; archive integrity (pg_restore --list)', 'Valid', 'Critical', 'A-new', 'S:backup');
c('BKP-002', 29, 'Restore', 'Restore into a disposable database; tables, rows, checksums, constraints', 'Identical', 'Critical', 'A-new', 'S:backup');
c('BKP-003', 29, 'Restore', 'Application connects to the restored database and answers identically', 'Identical', 'Critical', 'A-new', 'S:backup');
c('BKP-004', 29, 'Policy', 'Production backup schedule, retention, RPO/RTO against approved requirements', 'Documented', 'Critical', 'E', 'X', 'Requirements not supplied; production not touched');
c('BKP-005', 29, 'Files', 'Uploaded documents/photos are included in backup (stored outside the DB)', 'Included', 'High', 'M', null);

/* 30 Interoperability */
c('INTEROP-001', 30, 'External systems', 'External integrations: UploadThing (files), SMTP (password reset mail), Upstash Redis (rate limit) — contract, failure and timeout handling', 'Handled', 'Medium', 'A-todo', null);
c('INTEROP-002', 30, 'Government systems', 'Integration with approved external government systems', 'N/A if none', 'Low', 'E', 'X', 'None found in code; owner to confirm none is required');

/* SEC */
for (const [id, t, ev, sev] of [
  ['SEC-AUTH-001', 'No user enumeration on bad sign-in', 'R:SEC-AUTH-001', 'High'], ['SEC-AUTH-002', 'Bad credential shapes → 400, not 500', 'R:SEC-AUTH-002', 'Medium'],
  ['SEC-AUTH-006', 'Logout ends session; refresh cookie dead', 'R:SEC-AUTH-006', 'High'], ['SEC-AUTH-007', 'Deactivated accounts cannot sign in', 'R:SEC-AUTH-007', 'High'],
  ['SEC-SES-001', 'Refresh cookie HttpOnly / SameSite / path (Secure only in production)', 'R:SEC-SES-001', 'High'], ['SEC-SES-002', 'Refresh requires cookie + JSON content type', 'R:SEC-SES-002', 'Medium'],
  ['SEC-SES-003', 'Cross-origin refresh refused (CSRF)', 'R:SEC-SES-003', 'High'], ['SEC-SES-005', 'Token-reuse detection revokes all sessions', 'R:SEC-SES-005', 'High'],
  ['SEC-HDR-001', 'Security headers present, X-Powered-By absent', 'R:SEC-HDR-001', 'Medium'], ['SEC-HDR-002', 'API responses not cacheable', 'R:SEC-HDR-002', 'Low'],
  ['SEC-CORS-001', 'CORS allow-list', 'R:SEC-CORS-001', 'High'], ['SEC-INJ-001', 'SQL injection strings treated as data', 'R:SEC-INJ-001', 'Critical'],
  ['SEC-INJ-002', 'LIKE wildcards escaped', 'R:SEC-INJ-002', 'Medium'], ['SEC-XSS-001', 'No raw HTML rendering in frontend', 'R:SEC-XSS-001', 'High'],
  ['SEC-RATE-001', 'Per-IP sign-in throttling', 'R:SEC-RATE-001', 'High'], ['SEC-RATE-002', 'Per-account sign-in throttling', 'R:SEC-RATE-002', 'High'],
]) c(id + '-T', 'SEC', 'Security', t, 'As stated', sev, 'A-new', ev, 'OWASP A01/A02/A03/A05/A07');
c('SEC-DEP-001', 'SEC', 'Dependencies', 'npm audit: high/critical advisories need major upgrades (drizzle-orm, nodemailer, uploadthing, zod, react-router, exceljs, pptxgenjs; dev: vitest/vite)', 'Upgrade plan approved', 'High', 'A-new', 'S:audit', 'QA-10 (open decision)');
c('SEC-SCAN-001', 'SEC', 'Scanner', 'OWASP ZAP / authorised DAST scan of staging', 'No high findings', 'High', 'A-todo', null, 'ZAP not installed');
c('SEC-SAST-001', 'SEC', 'Static', 'Static analysis (eslint-security / CodeQL / Semgrep)', 'No high findings', 'Medium', 'A-todo', null);
c('SEC-FILE-001', 'SEC', 'Uploads', 'Unsafe file upload (type/size/magic bytes, path traversal) on photo and BOQ document endpoints', 'Rejected', 'High', 'A-todo', null);
c('SEC-SECRET-001', 'SEC', 'Secrets', 'Secrets in repository history (public repo) — owner action S-01', 'Rotated / repo private', 'Critical', 'E', 'X', 'S-01 / S-02 / S-08 / S-09 (owner actions)');
c('SEC-VAPT-001', 'SEC', 'VAPT', 'Independent VAPT by an approved auditor', 'Report received', 'Critical', 'E', 'X', 'Pending until performed by an approved auditor');

/* Additional executed checks (kept in the register so every result has a case) */
c('FUNC-ROLE-001', 3, 'PD role', 'PD: all pages visited in the UI without uncaught or console errors', 'No errors', 'High', 'A-new', 'R:UI-CON-PD');
c('FUNC-ROLE-002', 3, 'Viewer role', 'Viewer: all pages visited in the UI without uncaught or console errors', 'No errors', 'High', 'A-new', 'R:UI-CON-Viewer');
c('RBAC-020', 23, 'Pre-monsoon', 'POST /api/pre-monsoon blocked for PD/Viewer, writers reach validation', 'As stated', 'Critical', 'A-new', 'R:RBAC-PMN-001');
c('RBAC-021', 23, 'MoM', 'POST /api/mom blocked for PD/Viewer, writers reach validation', 'As stated', 'Critical', 'A-new', 'R:RBAC-MOM-001');
c('RBAC-022', 23, 'Navigation', 'PD in-app navigation to /audit is redirected', 'Redirected', 'High', 'A-new', 'R:RBAC-UI-PD-AUDIT');
c('RBAC-023', 23, 'Navigation', 'Viewer in-app navigation to /users is redirected', 'Redirected', 'High', 'A-new', 'R:RBAC-UI-Viewer-USERS');
c('RBAC-024', 23, 'Navigation', 'Viewer in-app navigation to /audit is redirected', 'Redirected', 'High', 'A-new', 'R:RBAC-UI-Viewer-AUDIT');
c('RBAC-025', 23, 'Direct URL', 'Viewer typing /audit into the address bar is redirected and stays signed in', 'Redirected', 'High', 'A-new', 'R:RBAC-URL-Viewer-AUDIT');
c('SEC-SES-004-T', 'SEC', 'Session', 'Observation: concurrent sessions allowed (first token survives a second sign-in) — policy to confirm', 'Owner confirms', 'Low', 'A-new', 'R:SEC-SES-004');
export const REGISTER = rows;
