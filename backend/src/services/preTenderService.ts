/**
 * Pre-Tender Dashboard service (bhaveshTask.md; drizzle/0023).
 *
 * Implements the operations of the reference UI (PreTenderDashboard.jsx's
 * api adapter) against the real database:
 *
 *   list · create · saveFields · saveRemarks · uploadBoq ·
 *   transfer(next | previous | sendBack) · transferToTender · history
 *
 * Every rule is enforced here — stage gates, field ownership, mandatory
 * send-back remarks, transfer eligibility, PD division scope. Each write runs
 * in one transaction that locks the affected rows, appends a stage-history
 * row and records the change in the existing audit trail, so a double click
 * or two users acting at once apply a change exactly once.
 *
 * A transfer moves the SAME project record into the Tender Dashboard
 * (module TENDER, stage Tender, sub-stage NIT Published). Nothing is copied;
 * the workflow row, documents and history stay as the read-only Pre-Tender
 * history.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import {
  division,
  preTenderDocument,
  preTenderStageHistory,
  preTenderWorkflow,
  project,
  sector,
  type PreTenderDocument,
  type PreTenderWorkflow,
} from '../db/schema.js';
import { recordAudit, type AuditActor, type DbExecutor } from '../lib/audit.js';
import { diffPreTender, diffProject } from '../lib/auditLabels.js';
import {
  cleanDocumentName,
  deleteDocumentFile,
  documentStorageDir,
  isPdf,
  saveDocument,
  sha256Hex,
  signDocumentLink,
} from '../lib/documentStorage.js';
import { toNumberOrNull } from '../lib/numbers.js';
import {
  FIELD_STAGE,
  FIRST_PRE_TENDER_STAGE,
  LAST_PRE_TENDER_STAGE,
  PRE_TENDER_FIELD_KEYS,
  PRE_TENDER_STAGE_KEYS,
  PRE_TENDER_STAGES,
  STAGE_INDEX,
  TENDER_ENTRY_SUB_STAGE,
  missingForStage,
  stageDef,
  stageLabel,
  type PreTenderFieldKey,
  type PreTenderStageKey,
} from '../lib/preTenderStages.js';
import { createProjectSchema } from '../lib/projectFields.js';
import { isIsoCalendarDate } from '../lib/fundsUc.js';
import { MAX_CR_AMOUNT } from '../lib/validators.js';
import { HttpError } from '../middleware/errorHandler.js';
import { assertActorCanCreate, insertProjectRow } from './projectsService.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Mandatory send-back remarks must say something. */
export const MIN_SEND_BACK_REMARKS = 5;

const NUMERIC_KEYS: readonly PreTenderFieldKey[] = ['aaAmountCr', 'boqAmountCr'];

/* ============================================================
 * Shapes
 * ============================================================ */

export type StageFields = Record<PreTenderFieldKey, string | number | null>;

export interface BoqDocumentOut {
  documentId: number;
  fileName: string;
  version: number;
  sizeBytes: number;
  uploadedByLabel: string;
  uploadedAt: Date;
  /** Same-origin link signed for the viewer, valid 30 minutes. */
  url: string;
}

export interface PreTenderListItem {
  projectId: string;
  projectName: string;
  divisionId: number | null;
  divisionName: string | null;
  department: string | null;
  schemeNames: string[];
  sectorName: string | null;
  stage: PreTenderStageKey;
  stageEnteredAt: Date;
  updatedAt: Date;
  remarks: string | null;
  fields: StageFields;
  boqDocument: BoqDocumentOut | null;
  /** Why the project cannot leave its stage yet (empty = ready). */
  missing: string[];
}

function fieldsOf(w: PreTenderWorkflow): StageFields {
  const out = {} as StageFields;
  for (const k of PRE_TENDER_FIELD_KEYS) {
    const v = (w as unknown as Record<string, unknown>)[k];
    out[k] = NUMERIC_KEYS.includes(k) ? toNumberOrNull(v as string | null) : ((v as string | null) ?? null);
  }
  return out;
}

function stageSnapshot(w: PreTenderWorkflow, stage: string): Record<string, unknown> {
  const f = fieldsOf(w);
  const out: Record<string, unknown> = { stage, stageLabel: stageLabel(stage) };
  for (const field of stageDef(stage)?.fields ?? []) out[field.key] = f[field.key];
  return out;
}

function presentDoc(d: PreTenderDocument, viewerUserId: number): BoqDocumentOut {
  return {
    documentId: d.documentId,
    fileName: d.fileName,
    version: d.version,
    sizeBytes: d.sizeBytes,
    uploadedByLabel: d.uploadedByLabel,
    uploadedAt: d.uploadedAt,
    url: signDocumentLink(d.documentId, viewerUserId),
  };
}

async function currentBoq(exec: DbExecutor, projectIds: string[]): Promise<Map<string, PreTenderDocument>> {
  if (projectIds.length === 0) return new Map();
  const rows = await exec
    .select()
    .from(preTenderDocument)
    .where(
      and(
        inArray(preTenderDocument.projectId, projectIds),
        eq(preTenderDocument.docType, 'BOQ'),
        eq(preTenderDocument.isCurrent, true),
      ),
    );
  return new Map(rows.map((r) => [r.projectId, r]));
}

async function addHistory(
  exec: DbExecutor,
  h: {
    projectId: string;
    action: 'CREATED' | 'FIELDS_UPDATED' | 'REMARKS_UPDATED' | 'DOCUMENT_UPLOADED' | 'MOVED_NEXT' | 'MOVED_PREVIOUS' | 'SENT_BACK' | 'TRANSFERRED';
    fromStage?: string | null;
    toStage?: string | null;
    remarks?: string | null;
    detail?: string | null;
    actor: AuditActor;
    snapshot?: Record<string, unknown> | null;
  },
): Promise<void> {
  await exec.insert(preTenderStageHistory).values({
    projectId: h.projectId,
    action: h.action,
    fromStage: h.fromStage ?? null,
    toStage: h.toStage ?? null,
    remarks: h.remarks ?? null,
    detail: h.detail ?? null,
    performedBy: h.actor.userId,
    performedByLabel: h.actor.username.slice(0, 60),
    performedByRole: h.actor.role,
    detailsSnapshot: h.snapshot ?? null,
  });
}

interface Locked {
  w: PreTenderWorkflow;
  projectName: string;
  divisionId: number | null;
  lifecycleModule: string;
}

/** Locks the projects' workflow + project rows for the rest of the transaction. */
async function lockMany(tx: Tx, projectIds: string[]): Promise<Map<string, Locked>> {
  const rows = await tx
    .select({
      w: preTenderWorkflow,
      projectName: project.projectName,
      divisionId: project.divisionId,
      lifecycleModule: project.lifecycleModule,
    })
    .from(preTenderWorkflow)
    .innerJoin(project, eq(project.projectId, preTenderWorkflow.projectId))
    .where(inArray(preTenderWorkflow.projectId, projectIds))
    .for('update');
  return new Map(rows.map((r) => [r.w.projectId, r]));
}

/** One project, or the same 404 every other project route gives (PDs: own division only). */
async function lockOne(tx: Tx, projectId: string, pdDivisionId: number | null): Promise<Locked> {
  const row = (await lockMany(tx, [projectId])).get(projectId);
  if (!row || (pdDivisionId !== null && row.divisionId !== pdDivisionId)) {
    throw new HttpError(404, 'PRE_TENDER_NOT_FOUND', `Project ${projectId} is not in the Pre-Tender Dashboard`);
  }
  return row;
}

function assertActive(l: Locked): void {
  if (l.w.transferredAt !== null || l.lifecycleModule !== 'PRE_TENDER') {
    throw new HttpError(
      409,
      'PRE_TENDER_TRANSFERRED',
      'This project has been transferred to the Tender Dashboard. Its Pre-Tender record is read-only.',
    );
  }
}

async function touch(tx: Tx, projectId: string, patch: Partial<PreTenderWorkflow> = {}): Promise<PreTenderWorkflow> {
  const [row] = await tx
    .update(preTenderWorkflow)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(preTenderWorkflow.projectId, projectId))
    .returning();
  if (!row) throw new Error('pre_tender_workflow update returned no row');
  return row;
}

/* ============================================================
 * List (Dashboard + Project Stages tabs)
 * ============================================================ */

export async function listPreTenderProjects(
  pdDivisionId: number | null,
  viewerUserId: number,
): Promise<{ items: PreTenderListItem[] }> {
  const where = [isNull(preTenderWorkflow.transferredAt), eq(project.lifecycleModule, 'PRE_TENDER')];
  if (pdDivisionId !== null) where.push(eq(project.divisionId, pdDivisionId));

  const rows = await db
    .select({
      w: preTenderWorkflow,
      projectName: project.projectName,
      divisionId: project.divisionId,
      divisionName: division.divisionName,
      department: project.sponsoringDept,
      remarks: project.remark,
      sectorName: sector.sectorName,
      schemeNames: sql<string[]>`ARRAY(
        SELECT s.scheme_name FROM project_scheme ps JOIN scheme s ON s.scheme_id = ps.scheme_id
        WHERE ps.project_id = ${project.projectId} ORDER BY s.scheme_name)`,
    })
    .from(preTenderWorkflow)
    .innerJoin(project, eq(project.projectId, preTenderWorkflow.projectId))
    .leftJoin(division, eq(division.divisionId, project.divisionId))
    .leftJoin(sector, eq(sector.sectorId, project.sectorId))
    .where(and(...where))
    .orderBy(desc(preTenderWorkflow.updatedAt), asc(project.projectName));

  const boq = await currentBoq(db, rows.map((r) => r.w.projectId));
  return {
    items: rows.map((r) => {
      const fields = fieldsOf(r.w);
      const doc = boq.get(r.w.projectId);
      return {
        projectId: r.w.projectId,
        projectName: r.projectName,
        divisionId: r.divisionId,
        divisionName: r.divisionName,
        department: r.department,
        schemeNames: r.schemeNames ?? [],
        sectorName: r.sectorName,
        stage: r.w.currentStage as PreTenderStageKey,
        stageEnteredAt: r.w.stageEnteredAt,
        updatedAt: r.w.updatedAt,
        remarks: r.remarks,
        fields,
        boqDocument: doc ? presentDoc(doc, viewerUserId) : null,
        missing: missingForStage(r.w.currentStage, fields, Boolean(doc)),
      };
    }),
  };
}

/* ============================================================
 * Create (New Project dialog)
 * ============================================================ */

export const createPreTenderSchema = z.object({
  projectName: z.string().trim().min(5, 'Project name must be at least 5 characters').max(300),
  divisionId: z.number().int().positive(),
  department: z.string().trim().max(150).optional(),
  schemeIds: z.array(z.number().int().positive()).min(1, 'Select a scheme').max(20),
  sectorId: z.number().int().positive(),
});
export type CreatePreTenderInput = z.infer<typeof createPreTenderSchema>;

export async function createPreTenderProject(
  input: CreatePreTenderInput,
  actor: AuditActor,
  pdDivisionId: number | null,
): Promise<{ projectId: string }> {
  // Same rule as every other way of creating a project: Basic Info is a
  // Fixed Input, so only MD / Admin (with "Can create projects") register.
  assertActorCanCreate(actor);
  const projectInput = createProjectSchema.parse({
    projectName: input.projectName,
    divisionId: input.divisionId,
    sectorId: input.sectorId,
    schemes: input.schemeIds,
    sponsoringDept: input.department ? input.department : null,
    status: 'Not Started',
    projectStageV2: 'Pre-Tender',
  });

  let projectId = '';
  await db.transaction(async (tx) => {
    projectId = await insertProjectRow(tx, projectInput, actor, pdDivisionId, { preTender: true });
    const [w] = await tx
      .insert(preTenderWorkflow)
      .values({
        projectId,
        currentStage: FIRST_PRE_TENDER_STAGE,
        createdBy: actor.userId,
        createdByLabel: actor.username.slice(0, 60),
      })
      .returning();
    if (!w) throw new Error('pre_tender_workflow insert returned no row');
    await addHistory(tx, { projectId, action: 'CREATED', toStage: FIRST_PRE_TENDER_STAGE, actor });
    await recordAudit(tx, {
      actor,
      action: 'Updated',
      projectId,
      projectNameSnapshot: input.projectName,
      changes: diffPreTender({ preTenderStage: null }, { preTenderStage: stageLabel(FIRST_PRE_TENDER_STAGE) }),
    });
  });
  return { projectId };
}

/* ============================================================
 * Stage fields (inline editing on the Project Stages tab)
 * ============================================================ */

const today = (): string => new Date().toISOString().slice(0, 10);

function fieldValueSchema(key: PreTenderFieldKey): z.ZodTypeAny {
  const def = stageDef(FIELD_STAGE[key])!.fields.find((f) => f.key === key)!;
  const empty = z.literal('').transform(() => null);
  switch (def.type) {
    case 'date':
      return z
        .string()
        .refine(isIsoCalendarDate, `${def.label} must be a valid date (YYYY-MM-DD)`)
        .refine((v) => v <= today(), `${def.label} cannot be in the future`)
        .nullable()
        .or(empty);
    case 'number':
      return z.coerce.number().min(0).max(MAX_CR_AMOUNT).nullable().or(empty);
    case 'select':
      return z.enum(def.options as [string, ...string[]]).nullable().or(empty);
    default:
      return z
        .string()
        .trim()
        .max(def.type === 'textarea' ? 2000 : def.key === 'consultantName' ? 200 : 80)
        .transform((v) => (v === '' ? null : v))
        .nullable();
  }
}

export const saveFieldsSchema = z.object({
  fields: z
    .record(z.string(), z.unknown())
    .refine((o) => Object.keys(o).length > 0, 'Nothing to save')
    .superRefine((o, ctx) => {
      for (const k of Object.keys(o)) {
        if (!(PRE_TENDER_FIELD_KEYS as readonly string[]).includes(k)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Unknown field "${k}"` });
        }
      }
    }),
});

export async function savePreTenderFields(
  projectId: string,
  body: z.infer<typeof saveFieldsSchema>,
  actor: AuditActor,
  pdDivisionId: number | null,
): Promise<void> {
  // Validate every value against its field definition.
  const parsed: Partial<Record<PreTenderFieldKey, unknown>> = {};
  for (const [k, v] of Object.entries(body.fields)) {
    const res = fieldValueSchema(k as PreTenderFieldKey).safeParse(v);
    if (!res.success) {
      throw new HttpError(400, 'VALIDATION_FAILED', res.error.issues[0]?.message ?? `Invalid value for ${k}`);
    }
    parsed[k as PreTenderFieldKey] = res.data;
  }

  await db.transaction(async (tx) => {
    const l = await lockOne(tx, projectId, pdDivisionId);
    assertActive(l);
    const stage = l.w.currentStage;
    // Earlier and later stages' information is preserved as it stands; only
    // the stage the project is at can be edited.
    const foreign = Object.keys(parsed).filter((k) => FIELD_STAGE[k as PreTenderFieldKey] !== stage);
    if (foreign.length > 0) {
      throw new HttpError(
        409,
        'PRE_TENDER_STAGE_NOT_CURRENT',
        `The project is at ${stageLabel(stage)}; only that stage's fields can be edited.`,
      );
    }
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed)) {
      patch[k] = NUMERIC_KEYS.includes(k as PreTenderFieldKey) && typeof v === 'number' ? String(v) : v;
    }
    const before = fieldsOf(l.w);
    const next = await touch(tx, projectId, patch as Partial<PreTenderWorkflow>);
    const after = fieldsOf(next);
    const keys = Object.keys(parsed) as PreTenderFieldKey[];
    const b: Record<string, unknown> = {};
    const a: Record<string, unknown> = {};
    for (const k of keys) {
      b[k] = before[k];
      a[k] = after[k];
    }
    const changes = diffPreTender(b, a);
    if (changes.length === 0) return;
    await addHistory(tx, {
      projectId,
      action: 'FIELDS_UPDATED',
      fromStage: stage,
      toStage: stage,
      detail: changes.map((c) => c.fieldLabel ?? c.fieldKey).join(', '),
      actor,
      snapshot: stageSnapshot(next, stage),
    });
    await recordAudit(tx, { actor, action: 'Updated', projectId, projectNameSnapshot: l.projectName, changes });
  });
}

/* ============================================================
 * Remarks (shared with the Tender Dashboard / Outstanding Gaps remark)
 * ============================================================ */

export const saveRemarksSchema = z.object({ remarks: z.string().trim().max(2000).nullable() });

export async function savePreTenderRemarks(
  projectId: string,
  body: z.infer<typeof saveRemarksSchema>,
  actor: AuditActor,
  pdDivisionId: number | null,
): Promise<void> {
  const remarks = body.remarks && body.remarks.length > 0 ? body.remarks : null;
  await db.transaction(async (tx) => {
    const l = await lockOne(tx, projectId, pdDivisionId);
    assertActive(l);
    const [pre] = await tx.select({ remark: project.remark }).from(project).where(eq(project.projectId, projectId));
    if ((pre?.remark ?? null) === remarks) return;
    await tx.update(project).set({ remark: remarks }).where(eq(project.projectId, projectId));
    await touch(tx, projectId);
    await addHistory(tx, { projectId, action: 'REMARKS_UPDATED', fromStage: l.w.currentStage, toStage: l.w.currentStage, remarks, actor });
    await recordAudit(tx, {
      actor,
      action: 'Updated',
      projectId,
      projectNameSnapshot: l.projectName,
      changes: diffProject({ remark: pre?.remark ?? null }, { remark: remarks }),
    });
  });
}

/* ============================================================
 * Stage moves — Transfer to Next / Previous Stage, Send back
 * ============================================================ */

export const transferSchema = z
  .object({
    projectIds: z.array(z.string().uuid()).min(1).max(100),
    direction: z.enum(['next', 'previous', 'sendBack']),
    remarks: z.string().trim().max(2000).optional(),
    /** The stage the user was looking at; projects no longer there are not moved (QA-06). */
    fromStage: z.enum(PRE_TENDER_STAGE_KEYS).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.direction === 'sendBack' && (v.remarks ?? '').length < MIN_SEND_BACK_REMARKS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['remarks'],
        message: `A reason (at least ${MIN_SEND_BACK_REMARKS} characters) is mandatory to send a project back.`,
      });
    }
  });
export type TransferInput = z.infer<typeof transferSchema>;

export interface MoveResult {
  moved: Array<{ projectId: string; from: string; to: string }>;
  failed: Array<{ projectId: string; name: string; reasons: string[] }>;
}

export async function transferPreTenderStage(
  input: TransferInput,
  actor: AuditActor,
  pdDivisionId: number | null,
): Promise<MoveResult> {
  const ids = [...new Set(input.projectIds)];
  const remarks = input.remarks && input.remarks.length > 0 ? input.remarks : null;
  const result: MoveResult = { moved: [], failed: [] };

  await db.transaction(async (tx) => {
    const locked = await lockMany(tx, ids);
    const boq = await currentBoq(tx, ids);
    for (const id of ids) {
      const l = locked.get(id);
      if (!l || (pdDivisionId !== null && l.divisionId !== pdDivisionId)) {
        result.failed.push({ projectId: id, name: 'Unknown project', reasons: ['Project not found'] });
        continue;
      }
      if (l.w.transferredAt !== null || l.lifecycleModule !== 'PRE_TENDER') {
        result.failed.push({ projectId: id, name: l.projectName, reasons: ['Already transferred to the Tender Dashboard'] });
        continue;
      }
      const from = l.w.currentStage as PreTenderStageKey;
      if (input.fromStage && from !== input.fromStage) {
        result.failed.push({ projectId: id, name: l.projectName, reasons: [`Already moved — now at ${stageLabel(from)}`] });
        continue;
      }
      const idx = STAGE_INDEX[from];
      let to: PreTenderStageKey;
      if (input.direction === 'next') {
        if (from === LAST_PRE_TENDER_STAGE) {
          result.failed.push({ projectId: id, name: l.projectName, reasons: ['Use “Transfer to Tender Dashboard” at the last stage'] });
          continue;
        }
        const miss = missingForStage(from, fieldsOf(l.w), boq.has(id));
        if (miss.length > 0) {
          result.failed.push({ projectId: id, name: l.projectName, reasons: miss });
          continue;
        }
        to = PRE_TENDER_STAGES[idx + 1]!.key;
      } else {
        if (idx === 0) {
          result.failed.push({ projectId: id, name: l.projectName, reasons: ['Already at the first stage'] });
          continue;
        }
        to = PRE_TENDER_STAGES[idx - 1]!.key;
      }

      await touch(tx, id, { currentStage: to, stageEnteredAt: sql`now()` as unknown as Date });
      await addHistory(tx, {
        projectId: id,
        action: input.direction === 'next' ? 'MOVED_NEXT' : input.direction === 'sendBack' ? 'SENT_BACK' : 'MOVED_PREVIOUS',
        fromStage: from,
        toStage: to,
        remarks,
        actor,
        snapshot: stageSnapshot(l.w, from),
      });
      await recordAudit(tx, {
        actor,
        action: 'Updated',
        projectId: id,
        projectNameSnapshot: l.projectName,
        changes: diffPreTender(
          { preTenderStage: stageLabel(from), ...(remarks ? { remarks: null } : {}) },
          { preTenderStage: stageLabel(to), ...(remarks ? { remarks } : {}) },
        ),
      });
      result.moved.push({ projectId: id, from, to });
    }
  });
  return result;
}

/* ============================================================
 * Transfer to Tender Dashboard
 * ============================================================ */

export const transferToTenderSchema = z.object({
  projectIds: z.array(z.string().uuid()).min(1).max(100),
  /** The confirmation dialog must have been accepted. */
  confirm: z.literal(true),
});

export async function transferToTender(
  input: z.infer<typeof transferToTenderSchema>,
  actor: AuditActor,
  pdDivisionId: number | null,
): Promise<MoveResult> {
  const ids = [...new Set(input.projectIds)];
  const result: MoveResult = { moved: [], failed: [] };

  await db.transaction(async (tx) => {
    const locked = await lockMany(tx, ids);
    const boq = await currentBoq(tx, ids);
    for (const id of ids) {
      const l = locked.get(id);
      if (!l || (pdDivisionId !== null && l.divisionId !== pdDivisionId)) {
        result.failed.push({ projectId: id, name: 'Unknown project', reasons: ['Project not found'] });
        continue;
      }
      if (l.w.transferredAt !== null || l.lifecycleModule !== 'PRE_TENDER') {
        result.failed.push({ projectId: id, name: l.projectName, reasons: ['Already transferred to the Tender Dashboard'] });
        continue;
      }
      if (l.w.currentStage !== LAST_PRE_TENDER_STAGE) {
        result.failed.push({ projectId: id, name: l.projectName, reasons: ['Only projects at TS & BOQ Approval can be transferred'] });
        continue;
      }
      const miss = missingForStage(l.w.currentStage, fieldsOf(l.w), boq.has(id));
      if (miss.length > 0) {
        result.failed.push({ projectId: id, name: l.projectName, reasons: miss });
        continue;
      }

      const [pre] = await tx
        .select({ projectStageV2: project.projectStageV2, aaAmountCr: project.aaAmountCr, sanctionDate: project.sanctionDate })
        .from(project)
        .where(eq(project.projectId, id));
      const [movedRow] = await tx
        .update(project)
        .set({
          lifecycleModule: 'TENDER',
          projectStageV2: 'Tender',
          tenderSubStage: TENDER_ENTRY_SUB_STAGE,
          // Carry the sanction onto the master, where the rest of the
          // application (AA Amount, Sanction Date) already reads it.
          aaAmountCr: l.w.aaAmountCr ?? pre?.aaAmountCr ?? null,
          sanctionDate: l.w.aaDate ?? pre?.sanctionDate ?? null,
        })
        .where(and(eq(project.projectId, id), eq(project.lifecycleModule, 'PRE_TENDER')))
        .returning({ projectId: project.projectId });
      if (!movedRow) {
        result.failed.push({ projectId: id, name: l.projectName, reasons: ['Already transferred to the Tender Dashboard'] });
        continue;
      }
      await touch(tx, id, {
        transferredAt: sql`now()` as unknown as Date,
        transferredBy: actor.userId,
        transferredByLabel: actor.username.slice(0, 60),
      });
      const to = `Tender: ${TENDER_ENTRY_SUB_STAGE}`;
      await addHistory(tx, {
        projectId: id,
        action: 'TRANSFERRED',
        fromStage: LAST_PRE_TENDER_STAGE,
        toStage: to,
        actor,
        snapshot: { ...fieldsOf(l.w), boqDocument: boq.get(id)?.fileName ?? null },
      });
      await recordAudit(tx, {
        actor,
        action: 'Updated',
        projectId: id,
        projectNameSnapshot: l.projectName,
        changes: [
          ...diffProject(
            { lifecycleModule: 'PRE_TENDER', projectStageV2: pre?.projectStageV2 ?? null, tenderSubStage: null },
            { lifecycleModule: 'TENDER', projectStageV2: 'Tender', tenderSubStage: TENDER_ENTRY_SUB_STAGE },
          ),
          ...diffPreTender({ preTenderStage: stageLabel(LAST_PRE_TENDER_STAGE) }, { preTenderStage: to }),
        ],
      });
      result.moved.push({ projectId: id, from: LAST_PRE_TENDER_STAGE, to });
    }
  });
  return result;
}

/* ============================================================
 * BOQ document (Stage 6)
 * ============================================================ */

export const uploadQuery = z.object({ fileName: z.string().max(300).optional() });

export async function uploadBoqDocument(
  projectId: string,
  fileName: string | undefined,
  data: Buffer,
  actor: AuditActor,
  pdDivisionId: number | null,
): Promise<BoqDocumentOut> {
  if (!documentStorageDir()) {
    throw new HttpError(503, 'DOCUMENTS_DISABLED', 'Document storage is not configured on this server (DOCUMENT_STORAGE_DIR).');
  }
  if (!isPdf(data)) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only PDF documents can be uploaded. The file is not a valid PDF.');
  }
  const ref = await saveDocument(data);
  try {
    const row = await db.transaction(async (tx) => {
      const l = await lockOne(tx, projectId, pdDivisionId);
      assertActive(l);
      if (l.w.currentStage !== LAST_PRE_TENDER_STAGE) {
        throw new HttpError(409, 'PRE_TENDER_STAGE_NOT_CURRENT', 'The BOQ document is uploaded at the TS & BOQ Approval stage.');
      }
      const [last] = await tx
        .select({ v: sql<number>`COALESCE(MAX(${preTenderDocument.version}), 0)::int` })
        .from(preTenderDocument)
        .where(and(eq(preTenderDocument.projectId, projectId), eq(preTenderDocument.docType, 'BOQ')));
      // An approved BOQ's document is frozen. When the approval was recorded
      // before any document was uploaded there is nothing to freeze yet, so
      // the first upload is allowed — otherwise the project could not leave
      // this stage without first withdrawing its approval.
      if (l.w.boqStatus === 'Approved' && (last?.v ?? 0) > 0) {
        throw new HttpError(409, 'PRE_TENDER_APPROVED_LOCKED', 'The BOQ is already approved. Set BOQ Approval back to Pending to replace the document.');
      }
      const version = (last?.v ?? 0) + 1;
      // Earlier versions are kept, just no longer current.
      await tx
        .update(preTenderDocument)
        .set({ isCurrent: false })
        .where(and(eq(preTenderDocument.projectId, projectId), eq(preTenderDocument.docType, 'BOQ'), eq(preTenderDocument.isCurrent, true)));
      const clean = cleanDocumentName(fileName);
      const [inserted] = await tx
        .insert(preTenderDocument)
        .values({
          projectId,
          docType: 'BOQ',
          version,
          fileName: clean,
          storageRef: ref,
          sizeBytes: data.length,
          sha256: sha256Hex(data),
          uploadedBy: actor.userId,
          uploadedByLabel: actor.username.slice(0, 60),
        })
        .returning();
      if (!inserted) throw new Error('pre_tender_document insert returned no row');
      await touch(tx, projectId);
      await addHistory(tx, {
        projectId,
        action: 'DOCUMENT_UPLOADED',
        fromStage: l.w.currentStage,
        toStage: l.w.currentStage,
        detail: `BOQ document v${version}: ${clean}`,
        actor,
      });
      await recordAudit(tx, {
        actor,
        action: 'Updated',
        projectId,
        projectNameSnapshot: l.projectName,
        changes: diffPreTender({ boqDocument: null }, { boqDocument: `v${version} · ${clean}` }),
      });
      return inserted;
    });
    return presentDoc(row, actor.userId ?? 0);
  } catch (err) {
    await deleteDocumentFile(ref); // no orphan file when the database write fails
    throw err;
  }
}

export async function getDocumentFileTarget(
  documentId: number,
): Promise<{ storageRef: string; fileName: string; divisionId: number | null } | null> {
  const [row] = await db
    .select({ storageRef: preTenderDocument.storageRef, fileName: preTenderDocument.fileName, divisionId: project.divisionId })
    .from(preTenderDocument)
    .innerJoin(project, eq(project.projectId, preTenderDocument.projectId))
    .where(eq(preTenderDocument.documentId, documentId))
    .limit(1);
  return row ?? null;
}

/* ============================================================
 * History (drawer + read-only Pre-Tender History in the Tender Dashboard)
 * ============================================================ */

export interface PreTenderHistoryOut {
  projectId: string;
  projectName: string;
  lifecycleModule: string;
  stage: PreTenderStageKey;
  stageEnteredAt: Date;
  createdAt: Date;
  createdByLabel: string | null;
  transferredAt: Date | null;
  transferredByLabel: string | null;
  fields: StageFields;
  documents: Array<BoqDocumentOut & { isCurrent: boolean }>;
  history: Array<{
    historyId: number;
    action: string;
    fromStage: string | null;
    toStage: string | null;
    remarks: string | null;
    detail: string | null;
    performedByLabel: string;
    performedByRole: string | null;
    performedAt: Date;
  }>;
}

export async function getPreTenderHistory(
  projectId: string,
  viewerUserId: number,
  pdDivisionId: number | null,
): Promise<PreTenderHistoryOut> {
  const [row] = await db
    .select({ w: preTenderWorkflow, projectName: project.projectName, divisionId: project.divisionId, lifecycleModule: project.lifecycleModule })
    .from(preTenderWorkflow)
    .innerJoin(project, eq(project.projectId, preTenderWorkflow.projectId))
    .where(eq(preTenderWorkflow.projectId, projectId))
    .limit(1);
  if (!row || (pdDivisionId !== null && row.divisionId !== pdDivisionId)) {
    throw new HttpError(404, 'PRE_TENDER_NOT_FOUND', `Project ${projectId} has no Pre-Tender record`);
  }
  const [docs, hist] = await Promise.all([
    db.select().from(preTenderDocument).where(eq(preTenderDocument.projectId, projectId)).orderBy(desc(preTenderDocument.version)),
    db
      .select()
      .from(preTenderStageHistory)
      .where(eq(preTenderStageHistory.projectId, projectId))
      .orderBy(asc(preTenderStageHistory.performedAt), asc(preTenderStageHistory.historyId)),
  ]);
  return {
    projectId,
    projectName: row.projectName,
    lifecycleModule: row.lifecycleModule,
    stage: row.w.currentStage as PreTenderStageKey,
    stageEnteredAt: row.w.stageEnteredAt,
    createdAt: row.w.createdAt,
    createdByLabel: row.w.createdByLabel,
    transferredAt: row.w.transferredAt,
    transferredByLabel: row.w.transferredByLabel,
    fields: fieldsOf(row.w),
    documents: docs.map((d) => ({ ...presentDoc(d, viewerUserId), isCurrent: d.isCurrent })),
    history: hist.map((h) => ({
      historyId: h.historyId,
      action: h.action,
      fromStage: h.fromStage,
      toStage: h.toStage,
      remarks: h.remarks,
      detail: h.detail,
      performedByLabel: h.performedByLabel,
      performedByRole: h.performedByRole,
      performedAt: h.performedAt,
    })),
  };
}
