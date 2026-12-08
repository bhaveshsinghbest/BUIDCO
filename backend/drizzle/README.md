# Database migrations

Hand-written PostgreSQL migrations, applied by `src/db/migrate.ts`:

- every `*.sql` file in this folder runs once, in file-name order;
- each file runs inside its own transaction;
- success is recorded in the `__migrations` table, so re-running is safe.

| Where | Command |
|---|---|
| Development (from `backend/`) | `npm run db:migrate` |
| Production server (built `dist/`, `NODE_ENV=production` and the database settings in the environment) | `npm run db:migrate:prod` |

Take a database backup (`pg_dump`) before applying migrations to any shared or production database.

**Automatic in production:** with `NODE_ENV=production` the server applies pending migrations itself before it starts
listening (`MIGRATE_ON_START`, on by default there). If a migration fails the server does not start, so a host that
keeps the previous version running on a failed deploy stays on the old code. Set `MIGRATE_ON_START=off` where a DBA
applies migrations by hand.

## Sequence

`0000_baseline.sql` → `0017_cos_eot_division.sql`, then `0019_funds_flow_uc_fields.sql`, `0020_refresh_token_session.sql`, `0021_rate_limit_counter.sql`, `0022_mmsvy_tender_archive.sql`, `0023_pre_tender_dashboard.sql`, `0024_remove_project_district.sql`.

## Migration 0018 is intentionally absent

**Do not recreate or apply a migration numbered 0018 without the project owner's authorisation.**

An experimental `0018_fund_flow.sql` (a transaction-ledger design for Funds Flow & UC, with tables `fund_transaction` and `uc_record`) was written during development on 13 November 2026, then withdrawn before it was ever committed or deployed. It was replaced by the per-project fields in `0019_funds_flow_uc_fields.sql`, because the specification's formulas and the Input Sheet need plain per-project figures that the ledger could not express. The developer kept a copy of the withdrawn file outside the repository.

The gap in numbering is harmless: the migrator does not require consecutive numbers.

What a DBA may see:

| Database | State | Action |
|---|---|---|
| Production / any server that never ran the experimental file | No `0018` row in `__migrations`, no `fund_transaction` / `uc_record` tables | None. `0000`→`0021` apply cleanly. |
| A developer database that ran the experimental file | `__migrations` contains `0018_fund_flow.sql`; tables `fund_transaction` and `uc_record` exist but nothing in the application reads or writes them | Leave them, or drop the two tables after taking a backup and with the owner's approval. Do not delete the `__migrations` row and do not re-add a 0018 file. |

## Recent security migrations (pre-audit remediation, November 2026)

| File | Purpose | Finding |
|---|---|---|
| `0020_refresh_token_session.sql` | Adds `session_id` and `session_started_at` to `refresh_token`, plus a partial index. Access tokens are bound to a live session, so logout, a password reset or the absolute session limit ends access immediately. Additive; existing sessions are adopted on their next refresh. | S-15 |
| `0021_rate_limit_counter.sql` | Creates `rate_limit_counter`, used when `RATE_LIMIT_STORE=postgres` so login limits are shared by all API instances without a third-party service. Additive. | S-14 |

## Tender Dashboard: MMSVY, archive and re-tender (November 2026)

`0022_mmsvy_tender_archive.sql` — additive; no existing value changes.

- Adds `scheme.tender_dashboard_only` and the scheme **Mukhyamantri Samagra Shahri Vikas Yojana (MMSVY)** with the flag set. Projects in such a scheme appear only in the Tender Dashboard.
- Adds the SQL function `is_portfolio_project(project_id)` and re-creates every portfolio view (`v_overview_kpis`, scheme / sector / district / division / region summaries, alerts, O&M, CoS/EoT, delay, gaps, management actions) with it. Column lists are unchanged, so `CREATE OR REPLACE VIEW` applies in place.
- Adds the `project.tender_archive_*` columns (archived at, type `Work Order Issued` / `Re-tendered`, sub-stage at archiving, reason, user, retain-until) with an all-or-nothing CHECK.
- Adds trigger `trg_project_archive_retention`: an archived project cannot be deleted until `tender_archive_retain_until` (2 years after archiving) has passed. It raises SQLSTATE `BUA01`, which the API answers with HTTP 409. A DBA who must purge a record early runs the DELETE in a transaction after `SET LOCAL buidco.allow_archive_purge = 'on';`.

Demo data for MMSVY (development only): `npm run db:seed-mmsvy-tender`.

## Pre-Tender Dashboard (December 2026)

`0023_pre_tender_dashboard.sql` — additive; no existing value changes.

- Adds `project.lifecycle_module` (`LEGACY` | `PRE_TENDER` | `TENDER`). Every existing project becomes `LEGACY` through the column default and is untouched. A CHECK keeps a `PRE_TENDER` project at Project Stage `Pre-Tender`; "Transfer to Tender Dashboard" moves it to `TENDER` / `Tender` / `NIT Published` in one statement (same record, no copy).
- Adds `pre_tender_workflow` (current stage of six, date entered, every stage's fields, transfer stamp), `pre_tender_stage_history` (append-only) and `pre_tender_document` (versioned BOQ PDFs).
- Adds trigger function `protect_pre_tender_record()`: history and documents cannot be edited or deleted (only `is_current` may flip to `FALSE` for a newer version); deleting the project still cascades. Raises SQLSTATE `BUA02` → HTTP 409.

Before deploying: take a `pg_dump`, apply the migration before starting the new API build, and set `DOCUMENT_STORAGE_DIR` to an absolute directory included in server backups (BOQ uploads answer 503 in production until it is set).

## District removed (December 2026)

`0024_remove_project_district.sql` — removes the District field (bhaveshTask.md, 08-Dec). Nothing is lost:

1. Copies the district list into `district_archive` and every project's district (id and name) into
   `project_district_archive` (keyed by project, no foreign key, so it outlives a deleted project).
2. Drops `v_district_summary` and rebuilds `v_pbg_expiry_alerts`, `v_insurance_expiry_alerts`, `v_outstanding_gaps`
   and `v_cos_eot_records` without `district_id` (otherwise unchanged).
3. Drops `idx_project_district`, `project.district_id` and the `district` table.

It runs in one transaction. Before deploying: take a `pg_dump`, then deploy the API build from the same commit (the
older build reads `project.district_id` and `district`). To bring a project's district back, read it from
`project_district_archive`.

## Project list indexes (December 2026)

`0025_project_list_indexes.sql` — adds three indexes and changes nothing else (findings QA-12 and QA-21):

- `idx_project_created_at_id` on `project (created_at DESC, project_id DESC)`, the project list's order and page
  cursor. Measured on a copy with 5,394 projects: list 133 ms → 16 ms; 50 simultaneous list requests 49 → 186 per
  second.
- `idx_project_nit_number` and `idx_project_tender_sub_stage` (partial), which the original development database
  had but no migration created, so a fresh installation lacked them.

All three use `IF NOT EXISTS`. Building them briefly blocks writes to `project` (milliseconds at this size).

## Marking the production database

The demo-data seeders refuse to write to a database marked as production. A DBA sets the mark once, on the production database only:

```sql
ALTER DATABASE <database_name> SET app.environment = 'production';
```

It takes effect for new connections and needs no schema change. See `src/db/seedGuard.ts`.
