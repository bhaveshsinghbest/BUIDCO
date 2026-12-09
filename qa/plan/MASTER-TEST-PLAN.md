# BUIDCo Dashboard — Master QA Test Plan (Task 0)

Prepared 2026-12-09 against commit `558be8d` plus the fixes listed in `defects.json`.
Environment used for every executed test: local machine, synthetic database `buidco_demo` (no real government data), scratch ports 4014/5185. Production and the user's own dev servers were not touched.

## 1. Inventory (verified from the code, not assumed)

| Area | What exists |
|---|---|
| Roles | `MD`, `Admin`, `PD` (division-scoped, two-step sign-in), `Viewer`; per-account switches `canCreate/Update/Delete/ViewProjects` |
| Pages (routes) | Overview, Sectors, Schemes, Projects (+ project page), Divisions (hidden for PD), CoS/EoT, Management Action, Outstanding Gaps, Pre-Monsoon Prep, Funds Flow & UC, MoM, O&M, Audit Trail (MD/Admin), User Management (MD/Admin/PD, hierarchical), Input Sheet (+ per project) |
| Panels / dialogs | Pre-Tender Dashboard, Tender Dashboard (panels, no route), MD briefing, project profile, fund card, CoS/EoT dialog, history drawer |
| API | ~96 route handlers under `/api/{health,auth,lookups,kpis,projects(+cos-eot,management-actions,milestones,geo-photos),pre-tender,pre-tender-files,mom,pre-monsoon,funds-uc,users,audit,uploads,photo-files}` |
| Database | PostgreSQL, 29 public tables, 25 SQL migration files (0000–0025), 25 views, 53 functions |
| Calculations | KPI views (status, AA/agreement/financial totals, utilisation %), delay and expiry buckets, funds balances / UC status, CoS/EoT variation %, milestone-weighted progress |
| Integrations (code) | UploadThing (files), SMTP (password-reset mail), Upstash Redis (rate limit, optional), local document/photo storage. No government-system integration found. |
| Deploy config | Render API + Neon (per earlier notes), Vercel static host (`frontend/vercel.json`), PM2 `ecosystem.config.cjs`. Real target (Render vs NIC server) must be confirmed by the owner. |

## 2. Existing testing tools (checked, not assumed)

| Tool | Status |
|---|---|
| Vitest + jsdom + React Testing Library | Present. Backend 28 files / 351 tests; frontend 34 files / 261 tests |
| Supertest | Present (backend devDependency), used by route tests |
| Playwright (Chromium, Firefox, WebKit, Edge channel) | Present; 17 spec files in `frontend/e2e` (login mocked; audit suites need a live stack) |
| autocannon | Present (`backend/perf/*`), reused by `qa/scripts/load-qa.mjs` |
| ESLint + TypeScript | Present; note `frontend npm run typecheck` checks nothing (solution tsconfig) — use `tsc -p tsconfig.app.json` |
| axe-core | **Missing** from the repo. Used from a scratch copy (v4.14.1) so no dependency changed. Recommend adding `@axe-core/playwright` as a devDependency — **needs approval** |
| k6 / JMeter / Newman / OWASP ZAP | **Missing.** autocannon covers basic load; ZAP/DAST and Newman need approval to install |
| Static security analysis (CodeQL/Semgrep) | **Missing** |

## 3. Testing architecture (added without touching the app structure)

```
qa/
  plan/      MASTER-TEST-PLAN.md · register-source.mjs (all planned cases) · defects.json · suite-results.json
  scripts/   api-qa.mjs (API+security+RBAC+data) · ui-qa.cjs (browser/axe/responsive/RBAC UI) · load-qa.mjs ·
             back-nav-1..4.cjs · build-register.mjs
  config/    (reserved)   data/ (reserved: synthetic data is produced by `npm run db:seed-demo-environment`)
  reports/   generated, git-ignored (security content): test-register.csv, *-results.json, axe-violations.json
  evidence/  git-ignored: screenshots, cold-load timings
  logs/      raw run logs (*.log already git-ignored)
```
Safety rules built into the scripts: they refuse non-localhost targets, read the demo password from a file (never print it), probe write endpoints only with invalid bodies / non-existent ids, and never call the cascading scheme/sector delete as MD.

## 4. Test coverage
`qa/reports/test-register.csv` (built by `node qa/scripts/build-register.mjs`) lists every case with ID, category (all 30 plus Security), module, scenario, expected result, severity, automation type, requirement, actual status and evidence. A case is **Pass/Fail only with evidence**; otherwise it is **Not Run** or **Pending (external)**.

Note on "30 categories": Tasks 1, 3, 4, 5 and 6 contain 12 + 5 + 5 + 4 + 4 = 30 categories. Task 2 (security) is additional and is tracked here as the `SEC` group.

## 5. What needs a human or an outside party (never claimed as passed)
- UAT approvals by authorised BUIDCo/UDHD staff (Task 6.1).
- Independent VAPT / GIGW audit by an approved auditor.
- Approved business rules for KPIs (only code-vs-database consistency was checked).
- Approved performance targets, RPO/RTO, supported-browser list.
- The real hosting target for deployment, TLS and header checks.
- Multi-hour soak test on a staging host.

## 6. Decisions needed before major changes (per Task 0 "wait for approval")
1. Install `@axe-core/playwright` (and optionally Newman, k6, ZAP) as dev tooling.
2. QA-40 colour-contrast changes (visual redesign of grey text).
3. QA-41 nested-interactive table rows (keyboard/screen-reader behaviour change).
4. QA-44 refresh rate limit for users behind one office address (security control).
5. QA-10 major dependency upgrades (drizzle-orm, zod, react-router, nodemailer, uploadthing, exceljs, pptxgenjs).
6. Confirm the "Financial utilisation %" denominator (currently AA amount).
