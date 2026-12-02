-- Pre-Tender Dashboard (bhaveshTask.md, December 2026).
--
-- Six stages before the Tender Dashboard:
--   DPR_CONSULTANT → FEASIBILITY → FINAL_DPR → SLTC → AA → TS_BOQ
--   → "Transfer to Tender Dashboard" → Tender / NIT Published
--
-- ADDITIVE ONLY. Every existing project gets lifecycle_module = 'LEGACY'
-- (the column default) and keeps its stage, sub-stage and records; no
-- permission or existing value changes.

-- ------------------------------------------------------------------
-- 1. Lifecycle module on the project master
-- ------------------------------------------------------------------

ALTER TABLE project
  ADD COLUMN lifecycle_module VARCHAR(12) NOT NULL DEFAULT 'LEGACY'
    CHECK (lifecycle_module IN ('LEGACY', 'PRE_TENDER', 'TENDER'));

-- A project in the Pre-Tender workflow always sits at Project Stage
-- "Pre-Tender"; only the transfer (which sets module TENDER and stage Tender
-- in one statement) takes it out, so no other path can move it.
ALTER TABLE project ADD CONSTRAINT project_pre_tender_stage CHECK (
  lifecycle_module <> 'PRE_TENDER' OR project_stage_v2 = 'Pre-Tender'
);

CREATE INDEX idx_project_lifecycle_module ON project (lifecycle_module)
  WHERE lifecycle_module <> 'LEGACY';

-- ------------------------------------------------------------------
-- 2. Workflow: current stage + every stage's fields (one row per project)
-- ------------------------------------------------------------------

CREATE TABLE pre_tender_workflow (
  project_id    TEXT PRIMARY KEY REFERENCES project(project_id) ON DELETE CASCADE,
  current_stage VARCHAR(20) NOT NULL DEFAULT 'DPR_CONSULTANT'
    CHECK (current_stage IN ('DPR_CONSULTANT', 'FEASIBILITY', 'FINAL_DPR', 'SLTC', 'AA', 'TS_BOQ')),
  stage_entered_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Stage 1 — DPR consultant hiring
  consultant_name         VARCHAR(200),
  consultant_hired_on     DATE,
  feasibility_received_on DATE,

  -- Stage 2 — Feasibility report
  feasibility_status         VARCHAR(20) CHECK (feasibility_status IS NULL OR feasibility_status IN ('Pending', 'Accepted', 'Rejected')),
  feasibility_accepted_on    DATE,
  feasibility_review_remarks TEXT,

  -- Stage 3 — Final DPR + Technical Approval
  dpr_submitted_on DATE,
  ta_number        VARCHAR(80),
  ta_date          DATE,
  ta_status        VARCHAR(20) CHECK (ta_status IS NULL OR ta_status IN ('Pending', 'Approved', 'Not Approved')),

  -- Stage 4 — SLTC
  sltc_meeting_date DATE,
  sltc_ref          VARCHAR(80),
  sltc_decision     VARCHAR(20) CHECK (sltc_decision IS NULL OR sltc_decision IN ('Pending', 'Cleared', 'Sent Back', 'On Hold')),
  sltc_remarks      TEXT,

  -- Stage 5 — Administrative Approval
  aa_number    VARCHAR(80),
  aa_date      DATE,
  aa_amount_cr NUMERIC(12, 2) CHECK (aa_amount_cr IS NULL OR aa_amount_cr >= 0),
  aa_status    VARCHAR(20) CHECK (aa_status IS NULL OR aa_status IN ('Pending', 'Approved', 'Sent Back', 'On Hold')),

  -- Stage 6 — Technical Sanction + BOQ (the BOQ document is in pre_tender_document)
  ts_number     VARCHAR(80),
  ts_date       DATE,
  boq_amount_cr NUMERIC(12, 2) CHECK (boq_amount_cr IS NULL OR boq_amount_cr >= 0),
  ts_status     VARCHAR(20) CHECK (ts_status IS NULL OR ts_status IN ('Pending', 'Approved', 'Sent Back', 'On Hold')),
  boq_status    VARCHAR(20) CHECK (boq_status IS NULL OR boq_status IN ('Pending', 'Approved', 'Sent Back', 'On Hold')),

  -- Transfer to the Tender Dashboard (the row is kept as the read-only history)
  transferred_at       TIMESTAMPTZ,
  transferred_by       INTEGER REFERENCES app_user(user_id) ON DELETE SET NULL,
  transferred_by_label VARCHAR(60),

  created_by       INTEGER REFERENCES app_user(user_id) ON DELETE SET NULL,
  created_by_label VARCHAR(60),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Only the final stage can be transferred.
  CONSTRAINT pre_tender_transfer_from_last CHECK (transferred_at IS NULL OR current_stage = 'TS_BOQ')
);

CREATE INDEX idx_ptw_active_stage ON pre_tender_workflow (current_stage) WHERE transferred_at IS NULL;

-- ------------------------------------------------------------------
-- 3. Stage history (append-only)
-- ------------------------------------------------------------------

CREATE TABLE pre_tender_stage_history (
  history_id   SERIAL PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES project(project_id) ON DELETE CASCADE,
  action       VARCHAR(30) NOT NULL CHECK (action IN (
    'CREATED', 'FIELDS_UPDATED', 'REMARKS_UPDATED', 'DOCUMENT_UPLOADED',
    'MOVED_NEXT', 'MOVED_PREVIOUS', 'SENT_BACK', 'TRANSFERRED'
  )),
  from_stage   VARCHAR(20),
  to_stage     VARCHAR(40),
  remarks      TEXT,
  detail       TEXT,
  performed_by       INTEGER REFERENCES app_user(user_id) ON DELETE SET NULL,
  performed_by_label VARCHAR(60) NOT NULL,
  performed_by_role  VARCHAR(10),
  performed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The stage's fields as they stood after the action, so earlier
  -- submissions stay readable after a send-back.
  details_snapshot JSONB
);

CREATE INDEX idx_pth_project ON pre_tender_stage_history (project_id, performed_at, history_id);

-- ------------------------------------------------------------------
-- 4. Stage documents (BOQ), versioned PDFs
-- ------------------------------------------------------------------

CREATE TABLE pre_tender_document (
  document_id SERIAL PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES project(project_id) ON DELETE CASCADE,
  doc_type    VARCHAR(20) NOT NULL CHECK (doc_type IN ('BOQ')),
  version     INTEGER NOT NULL CHECK (version >= 1),
  is_current  BOOLEAN NOT NULL DEFAULT TRUE,
  file_name   VARCHAR(200) NOT NULL,
  -- "local:<uuid>.pdf" under DOCUMENT_STORAGE_DIR — never a client path.
  storage_ref VARCHAR(80) NOT NULL UNIQUE,
  size_bytes  INTEGER NOT NULL CHECK (size_bytes > 0),
  sha256      CHAR(64) NOT NULL,
  uploaded_by       INTEGER REFERENCES app_user(user_id) ON DELETE SET NULL,
  uploaded_by_label VARCHAR(60) NOT NULL,
  uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, doc_type, version)
);

CREATE UNIQUE INDEX uq_ptd_current ON pre_tender_document (project_id, doc_type) WHERE is_current;

-- ------------------------------------------------------------------
-- 5. History and documents are permanent records
-- ------------------------------------------------------------------
-- Neither can be edited or deleted directly. Documents may only flip
-- is_current TRUE → FALSE when a newer version arrives. Deleting the
-- project still cascades (that runs inside the foreign key's own trigger,
-- so pg_trigger_depth() > 1).

CREATE OR REPLACE FUNCTION protect_pre_tender_record()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Pre-Tender records in % are permanent and cannot be deleted.', TG_TABLE_NAME
      USING ERRCODE = 'BUA02';
  END IF;

  -- Nested, not AND-ed: PL/pgSQL does not short-circuit, and the history
  -- table has no is_current column.
  IF TG_TABLE_NAME = 'pre_tender_document' THEN
    IF (to_jsonb(OLD) ->> 'is_current')::boolean
       AND NOT (to_jsonb(NEW) ->> 'is_current')::boolean
       AND (to_jsonb(NEW) - 'is_current') = (to_jsonb(OLD) - 'is_current') THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Pre-Tender records in % are permanent and cannot be edited.', TG_TABLE_NAME
    USING ERRCODE = 'BUA02';
END;
$$;

CREATE TRIGGER trg_pre_tender_history_immutable
  BEFORE UPDATE OR DELETE ON pre_tender_stage_history
  FOR EACH ROW EXECUTE FUNCTION protect_pre_tender_record();

CREATE TRIGGER trg_pre_tender_document_immutable
  BEFORE UPDATE OR DELETE ON pre_tender_document
  FOR EACH ROW EXECUTE FUNCTION protect_pre_tender_record();
