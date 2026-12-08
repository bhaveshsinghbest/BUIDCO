-- Remove the District field (bhaveshTask.md §3, December 2026).
--
-- The District column is removed from the MD Portfolio Briefing and from the
-- project data model: `project.district_id`, the `district` lookup table, the
-- District-wise summary view and the district column of four other views.
-- Division (with its Region) remains the project's location grouping.
--
-- SAFE FOR EXISTING RECORDS: before anything is dropped, every project's
-- district and the whole district list are copied into two archive tables, in
-- the same transaction as the drop (if any step fails, nothing changes). No
-- other column or row of any project is touched. To bring a project's district
-- back later, read it from `project_district_archive`.
--
-- Dependencies checked before writing this file (pg_depend, pg_proc,
-- pg_trigger): the four views re-created below and v_district_summary are the
-- only database objects that read district_id; no function or trigger does.

-- ------------------------------------------------------------------
-- 1. Archive (kept indefinitely; nothing in the application reads them)
-- ------------------------------------------------------------------

CREATE TABLE district_archive (
  district_id   INTEGER PRIMARY KEY,
  district_name VARCHAR(60) NOT NULL,
  archived_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO district_archive (district_id, district_name)
SELECT district_id, district_name FROM district;

-- No foreign key to project: the archive must survive a project's deletion,
-- and it must not block one either.
CREATE TABLE project_district_archive (
  project_id    TEXT PRIMARY KEY,
  district_id   INTEGER NOT NULL,
  district_name VARCHAR(60),
  archived_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO project_district_archive (project_id, district_id, district_name)
SELECT p.project_id, p.district_id, d.district_name
FROM project p
LEFT JOIN district d ON d.district_id = p.district_id
WHERE p.district_id IS NOT NULL;

COMMENT ON TABLE district_archive IS
  'Copy of the district lookup table taken by migration 0024 before it was dropped.';
COMMENT ON TABLE project_district_archive IS
  'Each project''s district as it stood when migration 0024 removed project.district_id.';

-- ------------------------------------------------------------------
-- 2. Views that read district_id. A view cannot lose a column through
--    CREATE OR REPLACE, so each is dropped and re-created with the same
--    definition minus district_id (no other view depends on these four).
-- ------------------------------------------------------------------

DROP VIEW v_district_summary;
DROP VIEW v_pbg_expiry_alerts;
DROP VIEW v_insurance_expiry_alerts;
DROP VIEW v_outstanding_gaps;
DROP VIEW v_cos_eot_records;

CREATE VIEW v_pbg_expiry_alerts AS
SELECT project_id, project_name, city, pbg_expiry_date,
       (pbg_expiry_date - CURRENT_DATE) AS days_left
FROM project
WHERE pbg_expiry_date IS NOT NULL
  AND (pbg_expiry_date - CURRENT_DATE) BETWEEN 0 AND 30
  AND is_portfolio_project(project_id)
ORDER BY days_left;

CREATE VIEW v_insurance_expiry_alerts AS
SELECT project_id, project_name, city, insurance_expiry_date,
       (insurance_expiry_date - CURRENT_DATE) AS days_left
FROM project
WHERE insurance_expiry_date IS NOT NULL
  AND (insurance_expiry_date - CURRENT_DATE) BETWEEN 0 AND 30
  AND is_portfolio_project(project_id)
ORDER BY days_left;

CREATE VIEW v_outstanding_gaps AS
SELECT project_id, project_name, sector_id, priority, remark, status
FROM project
WHERE remark IS NOT NULL AND TRIM(remark) <> '' AND status <> 'Completed'
  AND is_portfolio_project(project_id);

CREATE VIEW v_cos_eot_records AS
SELECT
  c.cos_id, c.project_id, p.project_name, p.sector_id,
  c.cos_number, c.cos_date, c.category, c.cos_amount_cr, c.variation_pct,
  c.eot_number, c.eot_days_granted, c.time_linked,
  c.original_end_date, c.new_end_date, c.revised_date,
  p.division_id
FROM cos_eot_item c
JOIN project p ON p.project_id = c.project_id
WHERE is_portfolio_project(p.project_id)
ORDER BY c.cos_date DESC NULLS LAST;

-- ------------------------------------------------------------------
-- 3. The column, its index and foreign key, then the lookup table
-- ------------------------------------------------------------------

DROP INDEX IF EXISTS idx_project_district;
ALTER TABLE project DROP COLUMN district_id;   -- also drops project_district_id_fkey
DROP TABLE district;
