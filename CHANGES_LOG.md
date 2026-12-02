# Changes log — QA / production-readiness pass, 2026-12-02

Original versions of every file below are in the full pre-change copy of the project:
`C:\Users\spine\Buidco_backups\UDHD_backup_20261202`
To undo a change, copy the file from that folder back over the current one. New files are undone by deleting them.

No database schema change, migration, dependency upgrade or UI redesign was made.

## Defect fixes

| Defect | File | What changed | Why |
|---|---|---|---|
| QA-01 | backend/src/services/projectsService.ts | A general project edit can no longer set the tender sub-stage. The server's own stage rules (entering/leaving Tender) still apply. | Any user with "Update projects" could jump a tender straight to "Work Order Issued", skipping the transfer workflow. |
| QA-01 | backend/src/db/seedAdvanceToAgreement.ts, seedDelayCategoryProjects.ts, seedDummyProjects.ts, seedDummyTenderDelayedProjects.ts, seedDummyTenderProjects.ts, seedMoreDummyProjects.ts | Demo-data scripts pass an explicit "allow sub-stage write" option. | They set sub-stages directly on purpose; the option is not reachable from the API. |
| QA-02, QA-03 | backend/src/services/usersService.ts | Changing a user's password or role, deactivating them, or removing a division now ends their sessions. | Existing sessions survived an administrator's password reset, and a Project Director kept access to a removed division. |
| QA-04 | backend/src/services/projectsService.ts | Tender transfer updates a project only if it is still at the stage it was read at; accepts the stage the user was looking at (`fromSubStage`). | Simultaneous clicks reported several moves and wrote several audit rows for one move. |
| QA-04 | frontend/src/app/api/projectsApi.ts, frontend/src/components/tender/TenderDashboardModal.tsx | Send `fromSubStage` with a transfer. | A stale screen now gets "Already moved" instead of moving the project again. |
| QA-05 | backend/src/services/projectsService.ts | NIT fields (set only by the Tender screen) are removed before the update; an edit with nothing left to change succeeds without writing. | An edit containing only a NIT field returned HTTP 500. |
| QA-06 | backend/src/services/preTenderService.ts | Pre-Tender transfer accepts the stage the user was looking at (`fromStage`) and skips projects that have already moved. | Four simultaneous "previous stage" requests moved a project four stages back. |
| QA-06 | frontend/src/app/api/preTenderApi.ts, frontend/src/components/preTender/PreTenderDashboardModal.tsx | Send `fromStage` with a transfer. | As above. |
| QA-07 | backend/src/app.ts | Adds a `Permissions-Policy` response header on API responses. | The header was missing. |

Both `fromSubStage` and `fromStage` are optional, so older clients keep working.

| Defect | File (under frontend/src) | What changed | Why |
|---|---|---|---|
| QA-13 | lib/a11y.ts (new), components/ui/ColumnFilter.tsx, components/preTender/PreTenderDashboardModal.tsx | Table header filters get an accessible name from their column ("Filter by Status"). | Screen readers announced them with no name (WCAG 4.1.2). |
| QA-13 | pages/DistrictsPage.tsx, DivisionsPage.tsx, OmPage.tsx, OutstandingGapsPage.tsx, AuditTrailPage.tsx; components/input-sheet/ProgressFinancialSection.tsx, GeoTaggingSection.tsx; components/md/MdSchemeSummaryModal.tsx; components/projects/ProjectProfileModal.tsx | Added names to search boxes and fields that only had a placeholder. | As above. |
| QA-14 | components/layout/AppShell.tsx | Added a "Skip to main content" link, visible only when focused from the keyboard. | Keyboard users had to tab through the header and menu on every page (WCAG 2.4.1). |
| QA-15 | lib/formatters.ts, features/preTender/preTenderStages.ts, components/input-sheet/OmDetailsSection.tsx | Calendar dates are read as calendar dates, not UTC midnight. | West of UTC every date showed one day early. No change for users in India. |
| QA-17 | app/api/authApi.ts | A refused start-up session check no longer resets the request cache when nobody was signed in. | A sign-in submitted before the check returned was cancelled silently. |

## Test-suite fixes (no application behaviour change)

| Defect | File | What changed | Why |
|---|---|---|---|
| QA-08 | frontend/e2e/tasks.audit.spec.ts, frontend/e2e/tender2.audit.spec.ts | "Tender Dashboard" selectors now match the exact name. | Since the Pre-Tender Dashboard was added they matched it first, so some tests failed and others passed against the wrong panel. |
| QA-08 | frontend/e2e/tasks.audit.spec.ts | The division drill-in row count now waits for the rows. | It counted before the table had loaded. |

## Tests added (no application behaviour change)

| File | Covers |
|---|---|
| backend/src/lib/preTenderStages.test.ts | Pre-Tender stage definitions and the gate for leaving each stage |
| backend/src/lib/documentStorage.test.ts | PDF detection, file-name cleaning, signed document links |
| frontend/src/features/preTender/preTenderStages.test.ts | Browser stage rules match the server; delay calculation |
| frontend/src/features/tender/tenderWorkflow.test.ts | Tender sub-stages match the server; bucketing and completion rules |
| frontend/src/lib/a11y.test.ts | Naming of table header filters (QA-13) |
| frontend/src/lib/formatters.dates.test.ts | Calendar dates west of UTC (QA-15) |
| frontend/src/app/baseQuery.test.ts (one test added) | A start-up check does not cancel a pending sign-in (QA-17) |

## Reports added

`qa-report/` holds the Production Readiness Report, the defect register, the inventory and the deployment steps.
It contains its own `.gitignore`, because the reports describe weaknesses that are still open.

## Sidebar navigation fix — 2 December 2026 (separate task, after the QA pass)

Problem: with the Tender or Pre-Tender Dashboard open, clicking **Overview** did nothing.
Cause: the dashboards are panels without a route, and the layout closed them only when the URL path changed.
The page underneath one is still `/`, so the path did not change.

| File (under frontend/src) | What changed |
|---|---|
| hooks/useOnNavigation.ts (new) | Reports every navigation, including one to the current page. A page rewriting its own filters in place is not counted. |
| hooks/useOnNavigation.test.tsx (new) | Five tests for those rules. |
| components/layout/AppShell.tsx | Uses it to close the dashboards and the mobile menu, replacing the path-only check. |

Original `AppShell.tsx`: `C:\Users\spine\Buidco_backups\UDHD_navfix_20261202_originals`.

## Database updates applied automatically on deploy — 2 December 2026

Problem: after deployment, Projects, Funds Flow & UC, Tender Dashboard and Pre-Tender Dashboard showed no data
("Internal server error"). Cause: pushing updates the code on Render, but nothing applied the two new database
migrations (0022, 0023), so the new code queried columns and tables that did not exist. Reproduced locally on a
copy with the old schema: those four failed, Overview worked.

| File (under backend/) | What changed |
|---|---|
| src/db/runMigrations.ts (new) | The migration runner, now shared; adds a lock so two processes cannot apply the same file. |
| src/db/runMigrations.test.ts (new) | Tests for when it runs and where the files are. |
| src/db/migrate.ts | The command-line migrator now uses it (same behaviour). |
| src/server.ts | In production, applies pending migrations before it starts. If one fails, the server does not start. |
| src/env.ts, .env.example, drizzle/README.md | New optional setting `MIGRATE_ON_START` (default: on in production, off in development). |

Verified locally: old schema -> four modules fail; first start applies 0022 and 0023 and they return data; next start
applies nothing; a deliberately broken migration stops startup and leaves the database unchanged.
Originals: `C:\Users\spine\Buidco_backups\UDHD_automigrate_20261202_originals`.
