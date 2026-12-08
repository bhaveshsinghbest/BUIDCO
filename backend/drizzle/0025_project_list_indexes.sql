-- Indexes for the project list and the Tender Dashboard (production-readiness
-- pass, December 2026; findings QA-12 and QA-21).
--
-- ADDITIVE ONLY: three indexes, no table, column or row is changed. Each is
-- IF NOT EXISTS, so a database that already has one (the original
-- development database had the two partial indexes, created outside the
-- migrations) is left as it is.
--
-- 1. idx_project_created_at_id serves the project list's order and its page
--    cursor (ORDER BY created_at DESC, project_id DESC; keyset "after"). At
--    5,394 projects it took the list from 133 ms to 16 ms, and 50
--    simultaneous list requests from 49 to 186 per second, with no errors.
-- 2. idx_project_nit_number and idx_project_tender_sub_stage existed in the
--    development database but in no migration, so a fresh installation
--    lacked them (QA-12). They match the development definitions exactly.
--
-- Building an index briefly blocks writes to `project` (milliseconds at
-- thousands of rows); reads are not blocked.

CREATE INDEX IF NOT EXISTS idx_project_created_at_id
  ON project (created_at DESC, project_id DESC);

CREATE INDEX IF NOT EXISTS idx_project_nit_number
  ON project (nit_number)
  WHERE nit_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_project_tender_sub_stage
  ON project (tender_sub_stage)
  WHERE tender_sub_stage IS NOT NULL;
