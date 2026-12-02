-- MMSVY scheme + Tender Dashboard archive / re-tender (bhaveshTask.md
-- Tasks 2, 5, 6).
--
-- Three parts, all additive — no existing value is changed or removed:
--
--   1. Tender-Dashboard-only schemes. `scheme.tender_dashboard_only` marks a
--      scheme whose projects live exclusively in the Tender Dashboard. The
--      new scheme "Mukhyamantri Samagra Shahri Vikas Yojana (MMSVY)" is the
--      first such scheme. `is_portfolio_project()` is the single definition
--      of "counts in the portfolio", and every portfolio view below is
--      re-created with it so MMSVY projects never reach a KPI, a summary,
--      an alert list or a chart. Each view keeps its exact column list —
--      CREATE OR REPLACE VIEW refuses any other change — so dependent views,
--      grants and the Drizzle declarations in src/db/views.ts are unaffected.
--
--   2. Archive columns on `project`. Archiving (after Work Order Issued) and
--      re-tendering both stamp these columns instead of deleting or copying
--      anything: the project row, its documents, financials, remarks, child
--      records and audit history all stay exactly where they were. The
--      Tender Dashboard reads `tender_archived_at` to keep archived projects
--      out of its active stages and pending counts.
--
--   3. Two-year retention. A BEFORE DELETE trigger refuses to delete an
--      archived project while `tender_archive_retain_until` has not passed,
--      whichever code path issues the DELETE (single delete, sector/scheme
--      cascade, ad-hoc SQL). The application checks first and answers with
--      a readable 409; the trigger is the backstop. A DBA who must purge a
--      record early can do so inside one transaction with
--        SET LOCAL buidco.allow_archive_purge = 'on';

-- ------------------------------------------------------------------
-- 1. Tender-Dashboard-only schemes
-- ------------------------------------------------------------------

ALTER TABLE scheme
  ADD COLUMN tender_dashboard_only BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO scheme (scheme_name, tender_dashboard_only)
VALUES ('Mukhyamantri Samagra Shahri Vikas Yojana (MMSVY)', TRUE)
ON CONFLICT (scheme_name) DO UPDATE SET tender_dashboard_only = TRUE;

-- TRUE unless the project belongs to at least one Tender-Dashboard-only
-- scheme. A project with no scheme at all stays in the portfolio, exactly
-- as before.
CREATE OR REPLACE FUNCTION is_portfolio_project(p_project_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM project_scheme ps
    JOIN scheme s ON s.scheme_id = ps.scheme_id
    WHERE ps.project_id = p_project_id
      AND s.tender_dashboard_only
  );
$$;

-- ------------------------------------------------------------------
-- 2. Archive / re-tender columns
-- ------------------------------------------------------------------

ALTER TABLE project
  ADD COLUMN tender_archived_at          TIMESTAMPTZ,
  ADD COLUMN tender_archive_type         VARCHAR(20)
    CHECK (tender_archive_type IS NULL OR tender_archive_type IN ('Work Order Issued', 'Re-tendered')),
  -- The sub-stage the project was at when archived. tender_sub_stage itself
  -- is left untouched, but it is cleared if the project later leaves the
  -- Tender stage, so the archive keeps its own copy.
  ADD COLUMN tender_archived_sub_stage   VARCHAR(30),
  ADD COLUMN tender_archive_remarks      TEXT,
  ADD COLUMN tender_archived_by          INTEGER REFERENCES app_user(user_id) ON DELETE SET NULL,
  -- Username at the time, so the record still names the user if the account
  -- is later removed (the same reason audit_log keeps user_label).
  ADD COLUMN tender_archived_by_label    VARCHAR(60),
  ADD COLUMN tender_archive_retain_until DATE;

-- An archive record is all-or-nothing: the stamp, its type, the stage it was
-- taken at and the retention date are always written together.
ALTER TABLE project ADD CONSTRAINT project_tender_archive_complete CHECK (
  (tender_archived_at IS NULL
     AND tender_archive_type IS NULL
     AND tender_archived_sub_stage IS NULL
     AND tender_archive_retain_until IS NULL)
  OR
  (tender_archived_at IS NOT NULL
     AND tender_archive_type IS NOT NULL
     AND tender_archived_sub_stage IS NOT NULL
     AND tender_archive_retain_until IS NOT NULL)
);

CREATE INDEX idx_project_tender_archived
  ON project (tender_archived_at DESC)
  WHERE tender_archived_at IS NOT NULL;

-- ------------------------------------------------------------------
-- 3. Two-year retention guard
-- ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION protect_archived_tender_project()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.tender_archive_retain_until IS NOT NULL
     AND OLD.tender_archive_retain_until >= CURRENT_DATE
     AND COALESCE(current_setting('buidco.allow_archive_purge', TRUE), '') <> 'on' THEN
    RAISE EXCEPTION
      'Project "%" is an archived tender record retained until %, and cannot be deleted before then.',
      OLD.project_name, OLD.tender_archive_retain_until
      USING ERRCODE = 'BUA01';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_project_archive_retention
  BEFORE DELETE ON project
  FOR EACH ROW
  EXECUTE FUNCTION protect_archived_tender_project();

-- ------------------------------------------------------------------
-- 4. Portfolio views — same definitions as before (0000 / 0004 / 0005 /
--    0014 / 0015 / 0016 / 0017) plus the is_portfolio_project() predicate.
--    Per-project helper views (v_project_effective_physical, the physical
--    rollups, v_project_cos_eot_rollup) are deliberately left alone: they
--    hold one row per project and the Tender Dashboard's project detail
--    still reads them for MMSVY projects.
-- ------------------------------------------------------------------

CREATE OR REPLACE VIEW v_overview_kpis AS
SELECT
  COUNT(*)                                                          AS total,
  COUNT(*) FILTER (WHERE p.status = 'Completed')                    AS completed,
  COUNT(*) FILTER (WHERE p.status = 'In Progress')                  AS in_progress,
  COUNT(*) FILTER (WHERE p.status = 'Delayed')                      AS delayed,
  COUNT(*) FILTER (WHERE p.status = 'On Hold')                      AS on_hold,
  COUNT(*) FILTER (WHERE p.status = 'Not Started')                  AS not_started,
  ROUND(SUM(COALESCE(p.aa_amount_cr,0)), 2)                         AS total_aa_cr,
  ROUND(SUM(COALESCE(p.agreement_amount_cr,0)), 2)                  AS total_agreement_cr,
  ROUND(SUM(COALESCE(p.financial_progress_cr,0)), 2)                AS total_financial_cr,
  ROUND(SUM(ep.physical_progress_pct)  / NULLIF(COUNT(*),0), 1)     AS avg_physical_pct,
  ROUND(SUM(COALESCE(p.financial_progress_pct,0)) / NULLIF(COUNT(*),0), 1) AS avg_financial_pct,
  ROUND(
    SUM(COALESCE(p.financial_progress_cr,0)) / NULLIF(SUM(COALESCE(p.aa_amount_cr,0)),0) * 100
  , 1)                                                               AS financial_utilisation_pct
FROM project p
JOIN v_project_effective_physical ep ON ep.project_id = p.project_id
WHERE is_portfolio_project(p.project_id);

CREATE OR REPLACE VIEW v_schedule_vs_actual AS
SELECT
  (SELECT avg_physical_pct FROM v_overview_kpis)                                     AS avg_actual_pct,
  ROUND(AVG(scheduled_progress_pct) FILTER (WHERE scheduled_progress_pct > 0), 1)     AS avg_scheduled_pct_raw,
  COUNT(*) FILTER (WHERE scheduled_progress_pct > 0)                                  AS projects_with_schedule,
  COALESCE(
    ROUND(AVG(scheduled_progress_pct) FILTER (WHERE scheduled_progress_pct > 0), 1),
    (SELECT avg_physical_pct FROM v_overview_kpis)
  )                                                                                    AS avg_scheduled_pct_effective
FROM project
WHERE is_portfolio_project(project_id);

CREATE OR REPLACE VIEW v_stage_buckets AS
SELECT COALESCE(project_stage_v2, 'Other')::text  AS stage,
       COUNT(*)                                    AS project_count,
       ROUND(SUM(COALESCE(aa_amount_cr, 0)), 2)    AS total_aa_cr
FROM project
WHERE is_portfolio_project(project_id)
GROUP BY COALESCE(project_stage_v2, 'Other')::text;

CREATE OR REPLACE VIEW v_work_type_counts AS
SELECT
  COUNT(*) FILTER (WHERE work_type = 'Tender Work')                            AS tender_works,
  COUNT(*) FILTER (WHERE work_type = 'Tender Service')                         AS tender_services,
  COUNT(*) FILTER (WHERE work_type = 'Pre-Monsoon')                            AS pre_monsoon,
  COUNT(*) FILTER (WHERE work_type = 'Pre-Monsoon' AND priority = 'High')      AS pre_monsoon_critical
FROM project
WHERE is_portfolio_project(project_id);

CREATE OR REPLACE VIEW v_financial_securities AS
SELECT
  ROUND(SUM(COALESCE(mob_advance_issued_cr,0)), 2)      AS total_mob_advance_cr,
  ROUND(SUM(COALESCE(advance_outstanding_cr,0)), 2)     AS total_advance_outstanding_cr,
  ROUND(SUM(COALESCE(retention_money_held_cr,0)), 2)    AS total_retention_cr,
  ROUND(SUM(COALESCE(pbg_amount_cr,0)), 2)              AS total_pbg_cr,
  ROUND(SUM(COALESCE(emd_amount_cr,0)), 2)              AS total_emd_cr,
  COUNT(*) FILTER (WHERE pbg_expiry_date IS NOT NULL AND pbg_expiry_date < CURRENT_DATE) AS pbg_expired_count
FROM project
WHERE is_portfolio_project(project_id);

CREATE OR REPLACE VIEW v_pbg_expiry_alerts AS
SELECT project_id, project_name, district_id, city, pbg_expiry_date,
       (pbg_expiry_date - CURRENT_DATE) AS days_left
FROM project
WHERE pbg_expiry_date IS NOT NULL
  AND (pbg_expiry_date - CURRENT_DATE) BETWEEN 0 AND 30
  AND is_portfolio_project(project_id)
ORDER BY days_left;

CREATE OR REPLACE VIEW v_insurance_expiry_alerts AS
SELECT project_id, project_name, district_id, city, insurance_expiry_date,
       (insurance_expiry_date - CURRENT_DATE) AS days_left
FROM project
WHERE insurance_expiry_date IS NOT NULL
  AND (insurance_expiry_date - CURRENT_DATE) BETWEEN 0 AND 30
  AND is_portfolio_project(project_id)
ORDER BY days_left;

-- v_om_expiry_alerts reads this view, so it inherits the predicate.
CREATE OR REPLACE VIEW v_om_status AS
SELECT
  p.project_id, p.project_name, p.om_agency,
  p.om_start_date AS start_date,
  COALESCE(p.om_end_date, p.om_start_date + (p.om_period_months || ' months')::INTERVAL) AS end_date,
  GREATEST(1, (COALESCE(p.om_end_date, p.om_start_date + (p.om_period_months || ' months')::INTERVAL)::DATE
               - p.om_start_date))                                                        AS total_days,
  GREATEST(0, CURRENT_DATE - p.om_start_date)                                              AS elapsed_days,
  (COALESCE(p.om_end_date, p.om_start_date + (p.om_period_months || ' months')::INTERVAL)::DATE
   - CURRENT_DATE)                                                                          AS days_left,
  LEAST(100, GREATEST(0, ROUND(
    GREATEST(0, CURRENT_DATE - p.om_start_date)::NUMERIC
    / NULLIF(GREATEST(1, (COALESCE(p.om_end_date, p.om_start_date + (p.om_period_months || ' months')::INTERVAL)::DATE
                          - p.om_start_date)), 0) * 100
  )))                                                                                        AS pct_elapsed,
  COALESCE(
    p.om_status_override,
    CASE
      WHEN CURRENT_DATE < p.om_start_date THEN 'Not Started'
      WHEN (COALESCE(p.om_end_date, p.om_start_date + (p.om_period_months || ' months')::INTERVAL)::DATE
            - CURRENT_DATE) < 0 THEN 'Expired'
      WHEN (COALESCE(p.om_end_date, p.om_start_date + (p.om_period_months || ' months')::INTERVAL)::DATE
            - CURRENT_DATE) <= 30 THEN 'Expiring Soon'
      ELSE 'Ongoing'
    END
  )                                                                                          AS status
FROM project p
WHERE p.status = 'Completed' AND p.om_applicable = TRUE AND p.om_start_date IS NOT NULL
  AND is_portfolio_project(p.project_id);

-- Scheme views: the Tender-Dashboard-only scheme rows themselves are left
-- out, and the project join only admits portfolio projects, so a project
-- that is in MMSVY *and* another scheme is not counted under either.
CREATE OR REPLACE VIEW v_scheme_chart AS
SELECT
  s.scheme_id,
  s.scheme_name,
  COUNT(ps.project_id)                                                              AS project_count,
  COALESCE(ROUND(AVG(ep.physical_progress_pct) FILTER (WHERE ps.project_id IS NOT NULL), 1), 0)  AS avg_physical_pct,
  COALESCE(ROUND(AVG(p.financial_progress_pct) FILTER (WHERE ps.project_id IS NOT NULL), 1), 0)  AS avg_financial_pct,
  COALESCE(SUM(p.agreement_amount_cr),  0) :: NUMERIC(14, 2)                        AS total_agreement_cr,
  COALESCE(SUM(p.financial_progress_cr), 0) :: NUMERIC(14, 2)                       AS total_financial_cr
FROM scheme s
LEFT JOIN project_scheme ps ON ps.scheme_id = s.scheme_id AND is_portfolio_project(ps.project_id)
LEFT JOIN project p ON p.project_id = ps.project_id
LEFT JOIN v_project_effective_physical ep ON ep.project_id = p.project_id
WHERE NOT s.tender_dashboard_only
GROUP BY s.scheme_id, s.scheme_name;

CREATE OR REPLACE VIEW v_status_donut AS
SELECT status, COUNT(*) AS project_count
FROM project
WHERE is_portfolio_project(project_id)
GROUP BY status;

CREATE OR REPLACE VIEW v_scheme_summary AS
SELECT s.scheme_id, s.scheme_name,
       COUNT(ps.project_id)                                                     AS total,
       COUNT(*) FILTER (WHERE p.status = 'Completed')                            AS completed,
       COUNT(*) FILTER (WHERE p.status = 'In Progress')                          AS in_progress,
       COUNT(*) FILTER (WHERE p.status = 'Delayed')                              AS delayed
FROM scheme s
LEFT JOIN project_scheme ps ON ps.scheme_id = s.scheme_id AND is_portfolio_project(ps.project_id)
LEFT JOIN project p ON p.project_id = ps.project_id
WHERE NOT s.tender_dashboard_only
GROUP BY s.scheme_id, s.scheme_name;

CREATE OR REPLACE VIEW v_scheme_kpi_summary AS
SELECT
  s.scheme_id,
  s.scheme_name,
  COUNT(ps.project_id)                                                                          AS total,
  COUNT(*) FILTER (WHERE p.status = 'Completed')                                                AS completed,
  COUNT(*) FILTER (WHERE p.status = 'In Progress')                                              AS in_progress,
  COUNT(*) FILTER (WHERE p.status = 'Delayed')                                                  AS delayed,
  COUNT(*) FILTER (WHERE p.status = 'On Hold')                                                  AS on_hold,
  COUNT(*) FILTER (WHERE p.status = 'Not Started')                                              AS not_started,
  COALESCE(ROUND(AVG(ep.physical_progress_pct) FILTER (WHERE ps.project_id IS NOT NULL), 1), 0) AS avg_physical_pct,
  COALESCE(ROUND(AVG(p.financial_progress_pct) FILTER (WHERE ps.project_id IS NOT NULL), 1), 0) AS avg_financial_pct,
  COALESCE(SUM(p.aa_amount_cr), 0) :: NUMERIC(14, 2)                                            AS total_aa_cr,
  COALESCE(SUM(p.financial_progress_cr), 0) :: NUMERIC(14, 2)                                   AS total_financial_cr,
  COALESCE(ROUND(
    SUM(COALESCE(p.financial_progress_cr,0)) / NULLIF(SUM(COALESCE(p.aa_amount_cr,0)),0) * 100
  , 1), 0)                                                                                       AS financial_utilisation_pct
FROM scheme s
LEFT JOIN project_scheme ps                ON ps.scheme_id = s.scheme_id
                                          AND is_portfolio_project(ps.project_id)
LEFT JOIN project p                        ON p.project_id  = ps.project_id
LEFT JOIN v_project_effective_physical ep  ON ep.project_id = p.project_id
WHERE NOT s.tender_dashboard_only
GROUP BY s.scheme_id, s.scheme_name;

CREATE OR REPLACE VIEW v_sector_summary AS
SELECT sec.sector_id, sec.sector_name,
       COUNT(p.project_id)                                    AS total,
       COUNT(*) FILTER (WHERE p.status = 'Completed')          AS completed,
       COUNT(*) FILTER (WHERE p.status = 'In Progress')        AS in_progress,
       COUNT(*) FILTER (WHERE p.status = 'Delayed')            AS delayed
FROM sector sec
LEFT JOIN project p ON p.sector_id = sec.sector_id AND is_portfolio_project(p.project_id)
GROUP BY sec.sector_id, sec.sector_name;

CREATE OR REPLACE VIEW v_district_summary AS
SELECT d.district_id, d.district_name,
       COUNT(p.project_id)                                          AS total,
       COUNT(*) FILTER (WHERE p.status = 'Completed')                AS completed,
       COUNT(*) FILTER (WHERE p.status = 'Delayed')                  AS delayed,
       ROUND(COUNT(*) FILTER (WHERE p.status = 'Completed')::NUMERIC
             / NULLIF(COUNT(p.project_id),0) * 100, 0)                AS completion_rate_pct
FROM district d
LEFT JOIN project p ON p.district_id = d.district_id AND is_portfolio_project(p.project_id)
GROUP BY d.district_id, d.district_name
HAVING COUNT(p.project_id) > 0
ORDER BY total DESC;

CREATE OR REPLACE VIEW v_division_summary AS
SELECT
  dv.division_id,
  dv.division_name,
  dv.region_id,
  r.region_name,
  COUNT(p.project_id)                                                       AS total,
  COUNT(*) FILTER (WHERE p.status = 'Completed')                            AS completed,
  COUNT(*) FILTER (WHERE p.status = 'In Progress')                          AS in_progress,
  COUNT(*) FILTER (WHERE p.status = 'Delayed')                              AS delayed,
  ROUND(
    COUNT(*) FILTER (WHERE p.status = 'Completed')::NUMERIC
    / NULLIF(COUNT(p.project_id), 0) * 100, 0
  )                                                                          AS completion_rate_pct,
  COUNT(*) FILTER (WHERE p.status = 'Not Started')                          AS not_started,
  COUNT(*) FILTER (WHERE p.status = 'On Hold')                              AS on_hold
FROM division dv
JOIN region r ON r.region_id = dv.region_id
LEFT JOIN project p ON p.division_id = dv.division_id AND is_portfolio_project(p.project_id)
GROUP BY dv.division_id, dv.division_name, dv.region_id, r.region_name
ORDER BY r.region_name, dv.division_name;

CREATE OR REPLACE VIEW v_region_summary AS
SELECT
  r.region_id,
  r.region_name,
  COUNT(DISTINCT dv.division_id)                                            AS division_count,
  COUNT(p.project_id)                                                       AS total,
  COUNT(*) FILTER (WHERE p.status = 'Completed')                            AS completed,
  COUNT(*) FILTER (WHERE p.status = 'In Progress')                          AS in_progress,
  COUNT(*) FILTER (WHERE p.status = 'Delayed')                              AS delayed,
  COUNT(*) FILTER (WHERE p.status = 'Not Started')                          AS not_started,
  COUNT(*) FILTER (WHERE p.status = 'On Hold')                              AS on_hold
FROM region r
LEFT JOIN division dv ON dv.region_id = r.region_id
LEFT JOIN project p ON p.division_id = dv.division_id AND is_portfolio_project(p.project_id)
GROUP BY r.region_id, r.region_name
ORDER BY r.region_name;

CREATE OR REPLACE VIEW v_cos_eot_records AS
SELECT
  c.cos_id, c.project_id, p.project_name, p.sector_id, p.district_id,
  c.cos_number, c.cos_date, c.category, c.cos_amount_cr, c.variation_pct,
  c.eot_number, c.eot_days_granted, c.time_linked,
  c.original_end_date, c.new_end_date, c.revised_date,
  p.division_id
FROM cos_eot_item c
JOIN project p ON p.project_id = c.project_id
WHERE is_portfolio_project(p.project_id)
ORDER BY c.cos_date DESC NULLS LAST;

CREATE OR REPLACE VIEW v_project_delay_status AS
SELECT
  p.project_id, p.project_name, p.status, p.planned_end_date,
  CASE WHEN COALESCE(r.has_cos_eot, FALSE)
       THEN COALESCE(p.revised_end_date, r.latest_revised_end_date)
       ELSE NULL END                                                          AS effective_revised_end_date,
  CASE
    WHEN p.planned_end_date IS NULL THEN NULL
    WHEN p.status = 'Completed' THEN 0
    ELSE GREATEST(0, CURRENT_DATE - p.planned_end_date)
  END                                                                          AS total_delay_days,
  CASE
    WHEN p.planned_end_date IS NULL OR p.status = 'Completed' THEN 0
    WHEN COALESCE(r.has_cos_eot, FALSE) AND COALESCE(p.revised_end_date, r.latest_revised_end_date) IS NOT NULL
      THEN LEAST(
             GREATEST(0, COALESCE(p.revised_end_date, r.latest_revised_end_date) - p.planned_end_date),
             GREATEST(0, CURRENT_DATE - p.planned_end_date)
           )
    ELSE 0
  END                                                                          AS covered_by_eot_days,
  CASE
    WHEN p.planned_end_date IS NULL OR p.status = 'Completed' THEN 0
    WHEN COALESCE(r.has_cos_eot, FALSE) AND COALESCE(p.revised_end_date, r.latest_revised_end_date) IS NOT NULL
      THEN GREATEST(0, CURRENT_DATE - COALESCE(p.revised_end_date, r.latest_revised_end_date))
    ELSE GREATEST(0, CURRENT_DATE - p.planned_end_date)
  END                                                                          AS uncovered_delay_days
FROM project p
LEFT JOIN v_project_cos_eot_rollup r ON r.project_id = p.project_id
WHERE is_portfolio_project(p.project_id);

CREATE OR REPLACE VIEW v_outstanding_gaps AS
SELECT project_id, project_name, sector_id, district_id, priority, remark, status
FROM project
WHERE remark IS NOT NULL AND TRIM(remark) <> '' AND status <> 'Completed'
  AND is_portfolio_project(project_id);

CREATE OR REPLACE VIEW v_management_action_summary AS
SELECT
  p.project_id, p.project_name,
  COUNT(m.item_id)                                       AS total_items,
  COUNT(*) FILTER (WHERE m.status = 'Open')                AS open_items,
  COUNT(*) FILTER (WHERE m.status = 'Closed')               AS closed_items
FROM project p
JOIN management_action_item m ON m.project_id = p.project_id
WHERE is_portfolio_project(p.project_id)
GROUP BY p.project_id, p.project_name;
