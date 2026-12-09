import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db/client.js';
import {
  auditLog,
  division,
  geoPhoto,
  minutesOfMeeting,
  preTenderDocument,
  project,
  projectScheme,
  scheme,
} from '../db/schema.js';
import type { Project } from '../db/schema.js';
import {
  FINAL_TENDER_SUB_STAGE,
  FIRST_TENDER_SUB_STAGE,
  TENDER_ARCHIVE_RETENTION_YEARS,
  tenderSubStages,
  type TenderArchiveType,
  type TenderSubStage,
} from '../db/enums.js';
import { vProjectEffectivePhysical } from '../db/views.js';
import { recordAudit, type AuditActor, type DbExecutor } from '../lib/audit.js';
import { diffProject } from '../lib/auditLabels.js';
import { toNumberOrNull } from '../lib/numbers.js';
import {
  decodeCursor,
  decodeOffsetCursor,
  encodeCursor,
  encodeOffsetCursor,
  exactTimestamp,
  keysetAfter,
} from '../lib/pagination.js';
import {
  expandQuery,
  ORIGIN_RANK,
  type ExpandedGroup,
  type ExpandedQuery,
  type ExpandedTerm,
} from '../lib/hindiSearch/index.js';
import { isTranslationEnabled, translateQuery } from '../lib/hindiSearch/translate.js';
import type { CreateProjectInput, UpdateProjectInput } from '../lib/projectFields.js';
import { HttpError } from '../middleware/errorHandler.js';
import { optionalDbId } from '../lib/ids.js';
import { isoDate } from '../lib/validators.js';
import { containsPattern } from '../lib/likePattern.js';
import { deleteLocalPhoto, isLocalPhotoRef } from '../lib/photoStorage.js';
import { deleteDocumentFile } from '../lib/documentStorage.js';

/**
 * Fixed Input fields (Input Sheet §1 / §5) — Basic Info + Contract & Security.
 * Only MD and Admin are allowed to change these; PD/Viewer patches are
 * silently stripped so they can still update Variable Input fields
 * (progress, remarks, geo photos, milestones, etc.) on the same request.
 *
 * The `schemes` many-to-many is not part of the `project` row's plain
 * columns but IS part of Basic Info from the user's POV, so it's guarded
 * separately in the update flow below.
 */
const FIXED_INPUT_KEYS = new Set<string>([
  // Basic Info
  'projectName', 'sectorId', 'city', 'divisionId',
  'contractor', 'pd', 'mainWork', 'physicalWorkProgressNote',
  'contractType', 'sponsoringDept', 'implementingAgency', 'sanctionDate',
  'projectBrief',
  // Contract & Security
  'agreementNumber', 'agreementDate', 'appointedDate',
  'contractValueCr', 'mobAdvanceIssuedCr', 'mobAdvanceRecoveredCr',
  'advanceOutstandingCr', 'retentionMoneyHeldCr',
  'pbgNumber', 'pbgAmountCr', 'pbgExpiryDate', 'pbgIssuingBank',
  'insurancePolicyNo', 'insurer', 'insuredAmountCr',
  'insuranceStartDate', 'insuranceExpiryDate',
  'emdAmountCr', 'emdRefNumber', 'emdDate',
  'totalPaymentsCr', 'lastPaymentDate', 'lastRaBillNo',
]);

const NUMERIC_KEYS = [
  'sanctionedCostCr',
  'aaAmountCr',
  'revisedAaAmountCr',
  'agreementAmountCr',
  'physicalProgressPct',
  'financialProgressCr',
  'financialProgressPct',
  'scheduledProgressPct',
  'contractValueCr',
  'mobAdvanceIssuedCr',
  'mobAdvanceRecoveredCr',
  'advanceOutstandingCr',
  'retentionMoneyHeldCr',
  'pbgAmountCr',
  'insuredAmountCr',
  'emdAmountCr',
  'totalPaymentsCr',
  'fundReceivedCr',
  'omPeriodMonths',
] as const satisfies readonly (keyof Project)[];

type NumericKey = (typeof NUMERIC_KEYS)[number];

type Numified<T> = {
  [K in keyof T]: K extends NumericKey ? number | null : T[K];
};

function numify<T extends Project>(row: T): Numified<T> {
  const out = { ...row } as Record<string, unknown>;
  for (const k of NUMERIC_KEYS) {
    out[k] = toNumberOrNull(row[k] as string | null);
  }
  return out as Numified<T>;
}

/* ============================================================
 * LIST
 * ============================================================ */

/* ============================================================
 * SEARCH MATCHING (bhaveshTask.md Tasks 4-9)
 *
 * One expanded term is matched against the project's STRUCTURED fields
 * plus the NAMES behind its division and scheme foreign keys.
 * The long free-text columns (project_brief, remark, main_work) are
 * deliberately excluded: including them makes a common word match almost
 * every project, which is worse than missing a few.
 *
 * Every value is bound as a parameter, never concatenated, so widening the
 * field set does not weaken the existing injection safety.
 * ============================================================ */

/** Fields matched with a case-insensitive substring (user text escaped — see lib/likePattern). */
function likeTargets(term: string) {
  const pattern = containsPattern(term);
  return [
    sql`${project.projectName} ILIKE ${pattern}`,
    // Contractor is one of the identifiers users look projects up by
    // (bhaveshTask.md §11.2) but was never part of the search.
    sql`${project.contractor} ILIKE ${pattern}`,
    sql`${project.nitNumber} ILIKE ${pattern}`,
    sql`${project.city} ILIKE ${pattern}`,
    sql`${project.sponsoringDept} ILIKE ${pattern}`,
    sql`${project.implementingAgency} ILIKE ${pattern}`,
    // status carries the Hindi status synonyms (पूर्ण -> Completed).
    sql`${project.status} ILIKE ${pattern}`,
    // A project ID is an opaque identifier, so only an exact hit is useful;
    // a substring match on it would be noise.
    sql`${project.projectId} = ${term}`,
    // Division / scheme are foreign keys — the searchable text lives in the
    // lookup tables, so each needs its own EXISTS.
    sql`EXISTS (SELECT 1 FROM ${division} dv
                WHERE dv.division_id = ${project.divisionId}
                  AND dv.division_name ILIKE ${pattern})`,
    sql`EXISTS (SELECT 1 FROM ${projectScheme} ps
                  JOIN ${scheme} s ON s.scheme_id = ps.scheme_id
                WHERE ps.project_id = ${project.projectId}
                  AND s.scheme_name ILIKE ${pattern})`,
  ];
}

/** True when any one of `terms` matches any searchable field. */
function matchesAnyTerm(terms: ExpandedTerm[]) {
  const perTerm = terms.map((t) => sql`(${sql.join(likeTargets(t.term), sql` OR `)})`);
  return sql`(${sql.join(perTerm, sql` OR `)})`;
}

/**
 * The search predicate.
 *
 *   match(raw query)  OR  (group1 AND group2 AND ...)
 *
 * AND across groups is what makes `पटना जल निकासी` mean "drainage projects
 * IN Patna" rather than "anything in Patna plus anything about drainage" —
 * an OR there turns the intersection the user asked for into a union. OR
 * inside a group is right because a group's terms are alternative spellings
 * of the SAME token, so any one of them is a hit.
 *
 * The raw query stays a top-level alternative so a query that is literally a
 * project name still matches it as a single string.
 */
function searchPredicate(expanded: ExpandedQuery) {
  const rawMatch = matchesAnyTerm([expanded.rawTerm]);
  if (expanded.groups.length === 0) return rawMatch;
  const groups = expanded.groups.map((g) => matchesAnyTerm(g.terms));
  return sql`(${rawMatch} OR (${sql.join(groups, sql` AND `)}))`;
}

/**
 * Relevance score, lower is better: 0 for an exact English match, 1 for a
 * dictionary synonym, 2 for a transliteration guess (Task 8 — "rank exact
 * English matches above synonym-based and transliteration-based matches").
 *
 * A row's score is the WORST tier among the groups, because every group had
 * to match for the row to qualify at all: a result found half exactly and
 * half by transliteration is only as trustworthy as its weakest link. A
 * literal hit on the whole query short-circuits to 0.
 */
function relevanceExpr(expanded: ExpandedQuery) {
  const groupScore = (group: ExpandedGroup) => {
    const branches = [0, 1]
      .map((tier) => ({ tier, terms: group.terms.filter((t) => ORIGIN_RANK[t.origin] === tier) }))
      .filter(({ terms }) => terms.length > 0)
      .map(({ tier, terms }) => sql`WHEN ${matchesAnyTerm(terms)} THEN ${tier}`);
    if (branches.length === 0) return sql`2`;
    return sql`(CASE ${sql.join(branches, sql` `)} ELSE 2 END)`;
  };

  // No token groups (e.g. a punctuation-only query) means every hit is a
  // literal match on the raw text, so all rows tie. Returning the bare
  // literal `0` here broke the query: Postgres reads `ORDER BY 0` as a
  // column position and rejects it ("ORDER BY position 0 is not in select
  // list" → HTTP 500 for searches like "%" or "_"). `0::int` is an
  // expression, not a position.
  if (expanded.groups.length === 0) return sql`0::int`;
  const scores = expanded.groups.map(groupScore);
  const worst =
    scores.length === 1 ? scores[0] : sql`GREATEST(${sql.join(scores, sql`, `)})`;
  return sql`(CASE WHEN ${matchesAnyTerm([expanded.rawTerm])} THEN 0 ELSE ${worst} END)`;
}

export const listProjectsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).optional(),
  /**
   * Jump straight to a row offset (the pager's Last / page-number buttons).
   * Takes precedence over `cursor`; the ordering is the same, so offset N is
   * exactly the row a cursor walk would reach after N rows.
   */
  offset: z.coerce.number().int().min(0).optional(),
  status: z.string().min(1).optional(),
  /** Filters on the new project_stage_v2 column (Phase A §3.2). */
  projectStage: z.string().min(1).optional(),
  contractType: z.string().min(1).optional(),
  /** Priority filter — applied in SQL so it holds across every page, not just the visible one. */
  priority: z.string().min(1).max(6).optional(),
  divisionId: optionalDbId,
  regionId: optionalDbId,
  sectorId: optionalDbId,
  schemeId: optionalDbId,
  search: z.string().min(1).max(200).optional(),
  /**
   * Which set of projects to list (drizzle/0022):
   *   portfolio       (default) every project except those in a
   *                   Tender-Dashboard-only scheme (MMSVY). What every
   *                   existing caller gets, unchanged for other projects.
   *   tender          the Tender Dashboard's active workflow: Tender-stage
   *                   projects, MMSVY included, archived ones excluded.
   *   tender-archive  the Tender Dashboard's Archived tab: every archived or
   *                   re-tendered project, MMSVY included.
   */
  scope: z.enum(['portfolio', 'tender', 'tender-archive']).default('portfolio'),
});
export type ListProjectsQuery = z.infer<typeof listProjectsQuery>;

/** SQL predicate: the project is part of the portfolio (not Tender-Dashboard-only). */
const isPortfolioProject = sql`is_portfolio_project(${project.projectId})`;

export interface ProjectListItem extends Numified<Project> {
  effectivePhysicalPct: number | null;
  isMilestoneWeighted: boolean | null;
  schemes: number[];
}

export async function listProjects(
  q: ListProjectsQuery,
  /**
   * PD's session division from JWT. When set, forces division_id filter
   * regardless of what's in `q` — PDs can't broaden scope via query params.
   */
  pdDivisionId: number | null = null,
): Promise<{ items: ProjectListItem[]; nextCursor: string | null; total: number }> {
  const filters = [] as ReturnType<typeof eq>[];
  if (q.scope === 'tender') {
    filters.push(eq(project.projectStageV2, 'Tender'), isNull(project.tenderArchivedAt));
  } else if (q.scope === 'tender-archive') {
    filters.push(isNotNull(project.tenderArchivedAt));
  } else {
    filters.push(isPortfolioProject);
  }
  if (q.status) filters.push(eq(project.status, q.status));
  // Phase A §3.2 — the UI's "Project Stage" filter targets the new column.
  if (q.projectStage) filters.push(eq(project.projectStageV2, q.projectStage));
  if (q.contractType) filters.push(eq(project.contractType, q.contractType));
  if (q.priority) filters.push(eq(project.priority, q.priority));
  // Phase C2 — PDs are locked to their session's division; the JWT claim
  // supersedes any divisionId in the query string.
  if (pdDivisionId !== null) {
    filters.push(eq(project.divisionId, pdDivisionId));
  } else if (q.divisionId) {
    filters.push(eq(project.divisionId, q.divisionId));
  }
  if (q.sectorId) filters.push(eq(project.sectorId, q.sectorId));

  // A search is relevance-ordered, so it cannot be keyset-paged — the sort
  // key is a computed score that many rows share. Searches page by offset
  // instead, behind an opaque cursor, so the API shape is unchanged either
  // way. See lib/pagination.ts.
  const searchText = q.search?.trim() ?? '';
  const isSearch = searchText !== '';
  let searchOffset = 0;
  // Keyset predicate for a cursor page. Kept out of `filters` so the total
  // count below covers the whole filtered set, not just rows after the cursor.
  let keysetFilter: ReturnType<typeof keysetAfter> | undefined;
  // An explicit offset (pager jump) bypasses the cursor in both modes.
  const useOffset = q.offset !== undefined;

  if (useOffset) {
    searchOffset = q.offset ?? 0;
  } else if (q.cursor) {
    if (isSearch) {
      searchOffset = decodeOffsetCursor(q.cursor);
    } else {
      const c = decodeCursor(q.cursor);
      keysetFilter = keysetAfter(project.createdAt, project.projectId, c.createdAt, c.id);
    }
  }

  // Region filter: pass through to project.divisionId via a subquery join,
  // since the project table has no region_id column of its own.
  // PDs never see a region filter — they're already pinned to a division.
  const regionClause = q.regionId && pdDivisionId === null
    ? sql`${project.divisionId} IN (SELECT ${division.divisionId} FROM ${division}
                                    WHERE ${division.regionId} = ${q.regionId})`
    : undefined;

  // The raw query is expanded into English terms before it ever reaches SQL
  // (Hindi, Hinglish and mixed-script input — Tasks 4-6). An English query
  // expands to itself, so existing behaviour is preserved; the field set is
  // a superset of the old name/id/NIT trio, so nothing that matched before
  // stops matching now.
  const expanded = isSearch ? expandQuery(searchText) : null;
  const hasTerms = expanded !== null && expanded.terms.length > 0;
  const searchClause = hasTerms ? searchPredicate(expanded) : undefined;

  const schemeJoin = q.schemeId
    ? sql`EXISTS (SELECT 1 FROM ${projectScheme} ps
                  WHERE ps.project_id = ${project.projectId}
                    AND ps.scheme_id = ${q.schemeId})`
    : undefined;

  /**
   * Run the listing. Parameterised by the search predicate so the optional
   * translation fallback can retry with widened terms without duplicating
   * the join, the filters or the ordering.
   */
  const runQuery = async (search: ReturnType<typeof searchPredicate> | undefined) => {
    const whereClauses = [...filters, keysetFilter, search, schemeJoin, regionClause].filter(
      (c): c is NonNullable<typeof c> => c !== undefined,
    );

    // Relevance first when searching, then the usual recency order as a
    // stable tiebreaker so equally-relevant rows never shuffle between pages.
    const orderBy =
      search !== undefined && expanded !== null
        ? [relevanceExpr(expanded), desc(project.createdAt), desc(project.projectId)]
        : [desc(project.createdAt), desc(project.projectId)];

    return db
      .select({
        p: project,
        createdAtExact: exactTimestamp(project.createdAt),
        effectivePhysicalPct: vProjectEffectivePhysical.physicalProgressPct,
        isMilestoneWeighted: vProjectEffectivePhysical.isMilestoneWeighted,
      })
      .from(project)
      .leftJoin(
        vProjectEffectivePhysical,
        eq(vProjectEffectivePhysical.projectId, project.projectId),
      )
      .where(whereClauses.length > 0 ? and(...whereClauses) : undefined)
      .orderBy(...orderBy)
      .limit(q.limit + 1)
      .offset(isSearch || useOffset ? searchOffset : 0);
  };

  /** Rows matching every filter and the search, ignoring the page position. */
  const countMatching = async (search: ReturnType<typeof searchPredicate> | undefined) => {
    const whereClauses = [...filters, search, schemeJoin, regionClause].filter(
      (c): c is NonNullable<typeof c> => c !== undefined,
    );
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(project)
      .where(whereClauses.length > 0 ? and(...whereClauses) : undefined);
    return row?.n ?? 0;
  };

  let activeSearch = searchClause;
  let rows = await runQuery(searchClause);

  // Translation fallback (Task 7) — last resort, and only on a miss.
  //
  // Gated on an EMPTY result, not on the query being Hindi: if the
  // dictionary and transliteration already found rows, paying for a network
  // round trip could only slow a search that already worked. Disabled by
  // default; translateQuery returns [] when the feature is off, so this
  // whole block costs one boolean in the normal case.
  if (hasTerms && rows.length === 0 && isTranslationEnabled()) {
    const translated = await translateQuery(searchText);
    if (translated.length > 0) {
      const widened = searchPredicate({
        ...expanded,
        // Replace the groups with ONE group of translated alternatives.
        // Keeping the original groups would AND them against the
        // translation and guarantee another empty result.
        groups: [
          {
            source: searchText,
            terms: translated.map((term) => ({ term, origin: 'translit' as const })),
          },
        ],
      });
      rows = await runQuery(widened);
      activeSearch = widened;
    }
  }

  const pageRows = rows.slice(0, q.limit);
  const pageIds = pageRows.map((r) => r.p.projectId);

  const schemeRows = pageIds.length > 0
    ? await db
        .select({ projectId: projectScheme.projectId, schemeId: projectScheme.schemeId })
        .from(projectScheme)
        .where(inArray(projectScheme.projectId, pageIds))
    : [];
  const schemesByProject = new Map<string, number[]>();
  for (const row of schemeRows) {
    const list = schemesByProject.get(row.projectId);
    if (list) list.push(row.schemeId);
    else schemesByProject.set(row.projectId, [row.schemeId]);
  }

  const items = pageRows.map((row) => ({
    ...numify(row.p),
    effectivePhysicalPct: toNumberOrNull(row.effectivePhysicalPct),
    isMilestoneWeighted: row.isMilestoneWeighted,
    schemes: schemesByProject.get(row.p.projectId) ?? [],
  }));

  let nextCursor: string | null = null;
  if (rows.length > q.limit) {
    if (isSearch) {
      nextCursor = encodeOffsetCursor(searchOffset + q.limit);
    } else {
      const last = pageRows[pageRows.length - 1];
      if (last) {
        nextCursor = encodeCursor({ createdAt: last.createdAtExact, id: last.p.projectId });
      }
    }
  }

  const total = await countMatching(activeSearch);
  return { items, nextCursor, total };
}

/* ============================================================
 * DETAIL
 * ============================================================ */

export interface ProjectDetail extends Numified<Project> {
  effectivePhysicalPct: number | null;
  isMilestoneWeighted: boolean | null;
  schemes: number[];
}

export async function getProject(
  projectId: string,
  pdDivisionId: number | null = null,
): Promise<ProjectDetail> {
  const [row] = await db
    .select({
      p: project,
      effectivePhysicalPct: vProjectEffectivePhysical.physicalProgressPct,
      isMilestoneWeighted: vProjectEffectivePhysical.isMilestoneWeighted,
    })
    .from(project)
    .leftJoin(vProjectEffectivePhysical, eq(vProjectEffectivePhysical.projectId, project.projectId))
    .where(eq(project.projectId, projectId))
    .limit(1);

  if (!row) {
    throw new HttpError(404, 'PROJECT_NOT_FOUND', `Project ${projectId} does not exist`);
  }
  // Phase C2 — if the requester is a PD, refuse access to projects outside
  // their session's division. Return 404 (not 403) so we don't reveal that
  // the project exists in some other division.
  if (pdDivisionId !== null && row.p.divisionId !== pdDivisionId) {
    throw new HttpError(404, 'PROJECT_NOT_FOUND', `Project ${projectId} does not exist`);
  }

  const schemeRows = await db
    .select({ schemeId: projectScheme.schemeId })
    .from(projectScheme)
    .where(eq(projectScheme.projectId, projectId));

  return {
    ...numify(row.p),
    effectivePhysicalPct: toNumberOrNull(row.effectivePhysicalPct),
    isMilestoneWeighted: row.isMilestoneWeighted,
    schemes: schemeRows.map((s) => s.schemeId),
  };
}

/* ============================================================
 * WRITES
 * ============================================================ */

async function fetchProjectSchemes(exec: DbExecutor, projectId: string): Promise<number[]> {
  const rows = await exec
    .select({ schemeId: projectScheme.schemeId })
    .from(projectScheme)
    .where(eq(projectScheme.projectId, projectId));
  return rows.map((r) => r.schemeId);
}

async function syncProjectSchemes(
  exec: DbExecutor,
  projectId: string,
  desired: number[],
): Promise<void> {
  const current = await fetchProjectSchemes(exec, projectId);
  const currentSet = new Set(current);
  const desiredSet = new Set(desired);
  const toAdd = desired.filter((s) => !currentSet.has(s));
  const toRemove = current.filter((s) => !desiredSet.has(s));
  if (toAdd.length > 0) {
    await exec.insert(projectScheme).values(toAdd.map((schemeId) => ({ projectId, schemeId })));
  }
  if (toRemove.length > 0) {
    await exec
      .delete(projectScheme)
      .where(
        and(eq(projectScheme.projectId, projectId), inArray(projectScheme.schemeId, toRemove)),
      );
  }
}

/**
 * A project in a Tender-Dashboard-only scheme (MMSVY) is shown nowhere but
 * the Tender Dashboard, which only lists Tender-stage projects — so it must
 * stay in the Tender stage. Without this, moving one to e.g. Construction
 * would make it vanish from every screen while still existing.
 */
async function assertTenderOnlySchemeStage(
  exec: DbExecutor,
  schemeIds: number[],
  stage: string | null | undefined,
  /**
   * drizzle/0023 — a project in the Pre-Tender workflow is listed by the
   * Pre-Tender Dashboard (every scheme, MMSVY included) until it is
   * transferred into Tender, so it is never invisible at stage Pre-Tender.
   */
  lifecycleModule: string | null = null,
): Promise<void> {
  if (schemeIds.length === 0 || stage === 'Tender') return;
  if (lifecycleModule === 'PRE_TENDER' && stage === 'Pre-Tender') return;
  const [hit] = await exec
    .select({ schemeName: scheme.schemeName })
    .from(scheme)
    .where(and(inArray(scheme.schemeId, schemeIds), eq(scheme.tenderDashboardOnly, true)))
    .limit(1);
  if (hit) {
    throw new HttpError(
      400,
      'TENDER_ONLY_SCHEME_STAGE',
      `Projects under ${hit.schemeName} are managed only in the Tender Dashboard, so their Project Stage must be Tender.`,
    );
  }
}

function stripSchemesFromPatch(input: CreateProjectInput | UpdateProjectInput): {
  schemes: number[] | undefined;
  fields: Record<string, unknown>;
} {
  const { schemes, ...rest } = input;
  return { schemes, fields: rest };
}

/**
 * Guard shared by single-create and bulk-import: creating a project
 * necessarily sets Basic Info + Contract & Security fields (Fixed Inputs).
 * Per the Input Sheet split, only MD/Admin may change those, so a
 * non-MD/Admin create is blocked outright even if their canCreateProjects
 * flag happens to be on.
 */
export function assertActorCanCreate(actor: AuditActor): void {
  if (actor.role !== 'MD' && actor.role !== 'Admin') {
    throw new HttpError(
      403,
      'FIXED_INPUT_ROLE_REQUIRED',
      'Only MD or Admin can create new projects (Basic Info + Contract & Security are Fixed Inputs).',
    );
  }
}

/**
 * Inserts one project row + its scheme links + audit entry, using whatever
 * executor the caller passes (a bare `db` or a `tx` from `db.transaction`).
 * Shared by `createProject` (own transaction), `createProjectsBulk` (one
 * shared transaction across every row, so the whole import is all-or-nothing)
 * and the Pre-Tender Dashboard's New Project (preTenderService), which passes
 * `{ preTender: true }` to register the project at stage Pre-Tender.
 */
export async function insertProjectRow(
  exec: DbExecutor,
  input: CreateProjectInput,
  actor: AuditActor,
  pdDivisionId: number | null,
  opts: { preTender?: boolean } = {},
): Promise<string> {
  const projectId = randomUUID();
  const { schemes, fields } = stripSchemesFromPatch(input);
  // Phase C2 — PDs create projects only in their own division; any client-
  // supplied divisionId is overwritten. Prevents payload manipulation.
  if (pdDivisionId !== null) {
    (fields as Record<string, unknown>).divisionId = pdDivisionId;
  }
  // Tender_Dashboard.md §2 + §9 — normalise the sub-stage / stage pairing
  // before we hit the DB CHECK constraint so the caller gets a useful 4xx
  // error rather than a raw Postgres integrity violation.
  if (opts.preTender) {
    Object.assign(fields, { lifecycleModule: 'PRE_TENDER', projectStageV2: 'Pre-Tender' });
  }
  reconcileTenderStageOnCreate(fields as Partial<Project>);
  await assertTenderOnlySchemeStage(
    exec,
    schemes ?? [],
    (fields as Partial<Project>).projectStageV2,
    opts.preTender ? 'PRE_TENDER' : null,
  );

  const [inserted] = await exec
    .insert(project)
    .values({ ...(fields as Partial<Project>), projectId, projectName: input.projectName })
    .returning();
  if (!inserted) throw new Error('project insert did not return a row');

  if (schemes && schemes.length > 0) {
    await exec.insert(projectScheme).values(schemes.map((schemeId) => ({ projectId, schemeId })));
  }

  const changes = diffProject({}, {
    ...(inserted as unknown as Record<string, unknown>),
    schemes: schemes ?? [],
  });

  await recordAudit(exec, {
    actor,
    action: 'Created',
    projectId,
    projectNameSnapshot: inserted.projectName,
    changes,
  });

  return projectId;
}

export async function createProject(
  input: CreateProjectInput,
  actor: AuditActor,
  pdDivisionId: number | null = null,
): Promise<ProjectDetail> {
  assertActorCanCreate(actor);
  let projectId = '';
  await db.transaction(async (tx) => {
    projectId = await insertProjectRow(tx, input, actor, pdDivisionId);
  });
  return getProject(projectId);
}

/**
 * Task 3 (bhaveshTask.md) — Import Project. Creates every row inside ONE
 * transaction so a failure partway through (e.g. a bad FK that slipped past
 * validation) rolls back the entire batch rather than leaving a partial set
 * of projects behind. Uses the exact same insert/audit path as a single
 * manual Create Project, so imported projects are indistinguishable from
 * manually-created ones.
 */
export async function createProjectsBulk(
  inputs: CreateProjectInput[],
  actor: AuditActor,
  pdDivisionId: number | null = null,
): Promise<ProjectDetail[]> {
  assertActorCanCreate(actor);
  const projectIds: string[] = [];
  await db.transaction(async (tx) => {
    for (const input of inputs) {
      projectIds.push(await insertProjectRow(tx, input, actor, pdDivisionId));
    }
  });
  return Promise.all(projectIds.map((id) => getProject(id)));
}

export async function updateProject(
  projectId: string,
  input: UpdateProjectInput,
  actor: AuditActor,
  pdDivisionId: number | null = null,
  opts: {
    /**
     * Development seeders only: set a tender sub-stage directly to rebuild
     * demo fixtures. No API route passes it — see the strip below.
     */
    allowSubStageWrite?: boolean;
  } = {},
): Promise<ProjectDetail> {
  const { schemes: rawSchemes, fields } = stripSchemesFromPatch(input);
  const patch = fields as Partial<Project>;
  // Phase C2 — PDs cannot reassign a project to another division. Silently
  // drop any divisionId in the patch; project-access middleware has already
  // verified they own this project.
  if (pdDivisionId !== null && 'divisionId' in patch) {
    delete (patch as Record<string, unknown>).divisionId;
  }
  // Fixed Input restriction — only MD/Admin may mutate Basic Info + Contract
  // & Security columns. Anything else in the patch (Variable Input fields
  // like progress %, remarks, geo URLs, etc.) still goes through unchanged.
  // Schemes M2M counts as Basic Info, so strip it too for non-MD/Admin.
  let schemes = rawSchemes;
  if (actor.role !== 'MD' && actor.role !== 'Admin') {
    for (const key of Object.keys(patch)) {
      if (FIXED_INPUT_KEYS.has(key)) {
        delete (patch as Record<string, unknown>)[key];
      }
    }
    schemes = undefined;
  }
  // NIT_addition_instructions.md §4 — NIT Number / NIT Date are editable only
  // via the dedicated PATCH /:id/nit endpoint (which enforces the sub-stage
  // rule). Likewise the tender sub-stage moves only through Transfer to
  // Next / Previous Stage, which enforces the workflow gates; accepting it
  // here let anyone with "Update projects" jump a tender straight to Work
  // Order Issued and on to Construction (QA-01). Both are silently dropped so
  // the Input Sheet, which round-trips them, keeps saving.
  delete (patch as Record<string, unknown>).nitNumber;
  delete (patch as Record<string, unknown>).nitDate;
  if (!opts.allowSubStageWrite) delete (patch as Record<string, unknown>).tenderSubStage;
  // What the caller actually asked to change. Nothing left (e.g. a request
  // carrying only NIT fields) means no row write — previously a 500 (QA-05).
  const requestedKeys = Object.keys(patch);

  const post = await db.transaction(async (tx) => {
    const [pre] = await tx.select().from(project).where(eq(project.projectId, projectId)).limit(1);
    if (!pre) {
      throw new HttpError(404, 'PROJECT_NOT_FOUND', `Project ${projectId} does not exist`);
    }
    const preSchemes = await fetchProjectSchemes(tx, projectId);

    // Tender_Dashboard.md §2 + §9 — normalise the tender sub-stage against
    // the incoming project stage, then reject illegal Construction/O&M
    // transitions before writing.
    reconcileTenderStageOnUpdate(pre, patch);
    if (requestedKeys.length === 0) {
      // Nothing requested: drop anything reconciliation added.
      for (const key of Object.keys(patch)) delete (patch as Record<string, unknown>)[key];
    }
    const patchKeys = Object.keys(patch);
    await assertTenderOnlySchemeStage(
      tx,
      schemes ?? preSchemes,
      'projectStageV2' in patch ? patch.projectStageV2 : pre.projectStageV2,
      pre.lifecycleModule,
    );

    let updated: Project = pre;
    if (patchKeys.length > 0) {
      const [next] = await tx
        .update(project)
        .set(patch)
        .where(eq(project.projectId, projectId))
        .returning();
      if (!next) throw new Error('project update did not return a row');
      updated = next;
    }

    let postSchemes = preSchemes;
    if (schemes !== undefined) {
      await syncProjectSchemes(tx, projectId, schemes);
      postSchemes = schemes;
    }

    const before: Record<string, unknown> = {
      ...(pre as unknown as Record<string, unknown>),
      schemes: preSchemes,
    };
    const after: Record<string, unknown> = {
      ...(updated as unknown as Record<string, unknown>),
      schemes: postSchemes,
    };
    // Only audit fields the caller actually supplied — a PATCH omitting a
    // field is "no change", so we shouldn't audit unchanged rows just
    // because their string representation drifted (e.g. numeric formatting).
    const scopedBefore: Record<string, unknown> = {};
    const scopedAfter: Record<string, unknown> = {};
    for (const key of patchKeys) {
      scopedBefore[key] = before[key];
      scopedAfter[key] = after[key];
    }
    if (schemes !== undefined) {
      scopedBefore.schemes = before.schemes;
      scopedAfter.schemes = after.schemes;
    }

    const changes = diffProject(scopedBefore, scopedAfter);

    if (changes.length > 0) {
      await recordAudit(tx, {
        actor,
        action: 'Updated',
        projectId,
        projectNameSnapshot: updated.projectName,
        changes,
      });
    }

    return updated;
  });

  return getProject(post.projectId);
}

/**
 * Two-year retention of archived tender records (bhaveshTask.md Task 5).
 * Throws a readable 409 when any of `rows` is still inside its retention
 * window. The DB trigger trg_project_archive_retention enforces the same
 * rule on every DELETE; this check only exists to name the project.
 */
export async function assertNoRetainedArchives(
  exec: DbExecutor,
  rows: Array<Pick<Project, 'projectName' | 'tenderArchiveRetainUntil'>>,
): Promise<void> {
  const retained = rows.filter((r) => r.tenderArchiveRetainUntil !== null);
  if (retained.length === 0) return;
  // Compare against the database's own CURRENT_DATE so this agrees with the
  // trigger to the day.
  const today = (
    (await exec.execute(sql`SELECT CURRENT_DATE::text AS today`)) as unknown as {
      rows: Array<{ today: string }>;
    }
  ).rows[0]?.today;
  const blocked = retained.filter((r) => today !== undefined && (r.tenderArchiveRetainUntil ?? '') >= today);
  if (blocked.length === 0) return;
  const first = blocked[0]!;
  throw new HttpError(
    409,
    'ARCHIVE_RETENTION_ACTIVE',
    blocked.length === 1
      ? `"${first.projectName}" is an archived tender record kept until ${first.tenderArchiveRetainUntil} and cannot be deleted before then.`
      : `${blocked.length} of the affected projects are archived tender records still inside their 2-year retention period (e.g. "${first.projectName}", kept until ${first.tenderArchiveRetainUntil}). They cannot be deleted yet.`,
  );
}

export async function deleteProject(projectId: string, actor: AuditActor): Promise<void> {
  // Photo files kept on this server (PHOTO_STORAGE=local) are removed once
  // the cascade has deleted their rows (finding S-21); so are the project's
  // Pre-Tender documents (drizzle/0023).
  let localPhotoRefs: string[] = [];
  let documentRefs: string[] = [];
  await db.transaction(async (tx) => {
    const [pre] = await tx.select().from(project).where(eq(project.projectId, projectId)).limit(1);
    if (!pre) {
      throw new HttpError(404, 'PROJECT_NOT_FOUND', `Project ${projectId} does not exist`);
    }
    await assertNoRetainedArchives(tx, [pre]);
    const preSchemes = await fetchProjectSchemes(tx, projectId);

    // audit_log + minutes_of_meeting FKs are ON DELETE SET NULL (0002_relax_project_fks.sql);
    // Postgres handles the nulling automatically at DELETE time.
    void auditLog;
    void minutesOfMeeting;

    await recordAudit(tx, {
      actor,
      action: 'Deleted',
      projectId,
      projectNameSnapshot: pre.projectName,
      changes: diffProject(
        {
          ...(pre as unknown as Record<string, unknown>),
          schemes: preSchemes,
        },
        {},
      ),
    });

    const photoRows = await tx
      .select({ url: geoPhoto.url })
      .from(geoPhoto)
      .where(eq(geoPhoto.projectId, projectId));
    localPhotoRefs = photoRows.map((r) => r.url).filter(isLocalPhotoRef);
    documentRefs = (
      await tx
        .select({ ref: preTenderDocument.storageRef })
        .from(preTenderDocument)
        .where(eq(preTenderDocument.projectId, projectId))
    ).map((r) => r.ref);

    await tx.delete(project).where(eq(project.projectId, projectId));
  });
  await Promise.all(localPhotoRefs.map((ref) => deleteLocalPhoto(ref)));
  await Promise.all(documentRefs.map((ref) => deleteDocumentFile(ref)));
}

/**
 * Cheap access check — reads only the division_id column. Used by the
 * pdProjectGuard middleware on every `/:projectId/*` route so PDs can't
 * touch nested resources (CoS/EoT, milestones, mgmt actions, geo photos,
 * physical/milestone history) belonging to another division.
 * Returns 404 to avoid leaking existence.
 */
export async function assertPdCanAccessProject(
  projectId: string,
  pdDivisionId: number,
): Promise<void> {
  const [row] = await db
    .select({ divisionId: project.divisionId })
    .from(project)
    .where(eq(project.projectId, projectId))
    .limit(1);
  if (!row) {
    throw new HttpError(404, 'PROJECT_NOT_FOUND', `Project ${projectId} does not exist`);
  }
  if (row.divisionId !== pdDivisionId) {
    throw new HttpError(404, 'PROJECT_NOT_FOUND', `Project ${projectId} does not exist`);
  }
}

/* ============================================================
 * TENDER WORKFLOW (Tendor_Dashboard.md)
 * ============================================================ */

/**
 * Normalise sub-stage against stage on create. Runs before the DB insert
 * so we can raise a friendly 400 instead of a raw CHECK-constraint 500.
 */
function reconcileTenderStageOnCreate(fields: Partial<Project>): void {
  const stage = fields.projectStageV2 ?? null;
  if (stage === 'Tender') {
    // Auto-assign the first sub-stage if the client didn't send one.
    if (!fields.tenderSubStage) {
      fields.tenderSubStage = FIRST_TENDER_SUB_STAGE;
    }
  } else {
    // Non-Tender stage: sub-stage MUST be null. Silently drop any value
    // so a stray client payload doesn't crash the insert.
    fields.tenderSubStage = null;
  }
  // Construction/O&M can't be created directly — those stages sit at the
  // tail of the tender workflow and must be reached via the transfer flow.
  if (stage === 'Construction' || stage === 'O&M') {
    throw new HttpError(
      400,
      'TENDER_WORKFLOW_REQUIRED',
      `Cannot create a project directly in ${stage}. Start in Tender, complete the workflow, then advance.`,
    );
  }
}

/**
 * Normalise sub-stage against stage on update AND enforce Construction/O&M
 * gating (Tendor_Dashboard.md §9). Existing rows already at those stages
 * are grandfathered — the gate only fires on transitions into them.
 */
function reconcileTenderStageOnUpdate(pre: Project, patch: Partial<Project>): void {
  const nextStage =
    'projectStageV2' in patch ? patch.projectStageV2 ?? null : pre.projectStageV2 ?? null;

  // drizzle/0023 — a project in the Pre-Tender workflow moves only through
  // the Pre-Tender Dashboard; its Project Stage stays Pre-Tender until it is
  // transferred (DB CHECK project_pre_tender_stage is the backstop).
  if (pre.lifecycleModule === 'PRE_TENDER' && nextStage !== pre.projectStageV2) {
    throw new HttpError(
      400,
      'PRE_TENDER_STAGE_LOCKED',
      'This project is in the Pre-Tender workflow. Its stage changes only through the Pre-Tender Dashboard, and it enters Tender by "Transfer to Tender Dashboard".',
    );
  }

  // Sub-stage / stage coupling — mirror the DB CHECK constraint at the API
  // edge so callers get a 400 not a 500.
  if (nextStage === 'Tender') {
    // Coming *into* Tender or staying inside it. If the patch doesn't ship
    // a sub-stage AND the pre-image had none, seed the first one.
    if (!('tenderSubStage' in patch)) {
      if (!pre.tenderSubStage) {
        patch.tenderSubStage = FIRST_TENDER_SUB_STAGE;
      }
    } else if (!patch.tenderSubStage) {
      // Explicit null while staying in Tender is nonsensical.
      patch.tenderSubStage = FIRST_TENDER_SUB_STAGE;
    }
  } else {
    // Leaving Tender — force sub-stage to null so the coupling holds.
    patch.tenderSubStage = null;
  }

  // A re-tendered tender was abandoned, not awarded — whatever sub-stage it
  // reached, it never produced a work order to build against.
  if (
    nextStage === 'Construction' &&
    pre.projectStageV2 !== 'Construction' &&
    pre.tenderArchiveType === 'Re-tendered'
  ) {
    throw new HttpError(
      400,
      'TENDER_RETENDERED',
      'Cannot move to Construction — this tender was re-tendered and is kept only as an archived record.',
    );
  }

  // Construction gating. Only fires when we're actually transitioning INTO
  // Construction from something else; rows already at Construction retain
  // their value (grandfathering).
  if (
    nextStage === 'Construction' &&
    pre.projectStageV2 !== 'Construction' &&
    pre.tenderSubStage !== FINAL_TENDER_SUB_STAGE
  ) {
    throw new HttpError(
      400,
      'TENDER_WORKFLOW_INCOMPLETE',
      `Cannot move to Construction — project has not reached ${FINAL_TENDER_SUB_STAGE} in the Tender workflow.`,
    );
  }

  // O&M gating: only reachable once Construction was picked AND the
  // Execution Status is Completed. Same grandfather rule.
  if (
    nextStage === 'O&M' &&
    pre.projectStageV2 !== 'O&M' &&
    !(pre.projectStageV2 === 'Construction' && pre.status === 'Completed')
  ) {
    throw new HttpError(
      400,
      'CONSTRUCTION_INCOMPLETE',
      'Cannot move to O&M — Construction must be Completed first (Execution Status = Completed).',
    );
  }
}

export const tenderTransferSchema = z.object({
  projectIds: z.array(z.string().uuid()).min(1).max(100),
  direction: z.enum(['next', 'prev']),
  /** The sub-stage the user was looking at; rows no longer there are skipped (QA-04). */
  fromSubStage: z.enum(tenderSubStages).optional(),
});
export type TenderTransferInput = z.infer<typeof tenderTransferSchema>;

export interface TenderTransferResult {
  moved: Array<{ projectId: string; from: TenderSubStage; to: TenderSubStage }>;
  skipped: Array<{ projectId: string; reason: string }>;
}

/**
 * Bulk-advance / reverse selected projects through the tender sub-stage
 * workflow (Tendor_Dashboard.md §7). Runs inside a single transaction so
 * a mid-batch failure rolls back cleanly. Skips (rather than fails) rows
 * that can't move — the UI surfaces those in the response summary.
 */
export async function transferTenderSubStage(
  input: TenderTransferInput,
  actor: AuditActor,
  pdDivisionId: number | null = null,
): Promise<TenderTransferResult> {
  const step = input.direction === 'next' ? 1 : -1;
  const result: TenderTransferResult = { moved: [], skipped: [] };

  await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        projectId: project.projectId,
        projectName: project.projectName,
        divisionId: project.divisionId,
        projectStageV2: project.projectStageV2,
        tenderSubStage: project.tenderSubStage,
        nitNumber: project.nitNumber,
        nitDate: project.nitDate,
        tenderArchiveType: project.tenderArchiveType,
      })
      .from(project)
      .where(inArray(project.projectId, input.projectIds));

    const foundIds = new Set(rows.map((r) => r.projectId));
    for (const id of input.projectIds) {
      if (!foundIds.has(id)) {
        result.skipped.push({ projectId: id, reason: 'Project not found' });
      }
    }

    for (const row of rows) {
      if (pdDivisionId !== null && row.divisionId !== pdDivisionId) {
        // Don't leak existence to a PD — mask as "not found".
        result.skipped.push({ projectId: row.projectId, reason: 'Project not found' });
        continue;
      }
      if (row.projectStageV2 !== 'Tender') {
        result.skipped.push({
          projectId: row.projectId,
          reason: `Project is in stage ${row.projectStageV2 ?? '(none)'}; only Tender-stage projects can be transferred.`,
        });
        continue;
      }
      if (row.tenderArchiveType !== null) {
        result.skipped.push({
          projectId: row.projectId,
          reason: `Project is archived (${row.tenderArchiveType}); archived tenders cannot change stage.`,
        });
        continue;
      }
      const current = row.tenderSubStage as TenderSubStage | null;
      if (!current) {
        result.skipped.push({ projectId: row.projectId, reason: 'Missing tender sub-stage' });
        continue;
      }
      if (input.fromSubStage && current !== input.fromSubStage) {
        result.skipped.push({
          projectId: row.projectId,
          reason: `Already moved — the project is now at ${current}. Refresh and try again if needed.`,
        });
        continue;
      }
      const idx = tenderSubStages.indexOf(current);
      if (idx < 0) {
        result.skipped.push({ projectId: row.projectId, reason: 'Unknown tender sub-stage' });
        continue;
      }
      const nextIdx = idx + step;
      if (nextIdx < 0 || nextIdx >= tenderSubStages.length) {
        result.skipped.push({
          projectId: row.projectId,
          reason:
            step > 0
              ? 'Already at the final tender sub-stage'
              : 'Already at the first tender sub-stage',
        });
        continue;
      }
      // NIT gating (NIT_addition_instructions.md §2) — moving forward out of
      // NIT Published requires both NIT Number and NIT Date. Backward moves
      // don't need this since we're going upstream, not committing.
      if (step > 0 && current === 'NIT Published' && (!row.nitNumber || !row.nitDate)) {
        result.skipped.push({
          projectId: row.projectId,
          reason:
            'Please enter both NIT Number and NIT Date before transferring the project to the next Tender stage.',
        });
        continue;
      }
      const to = tenderSubStages[nextIdx] as TenderSubStage;
      // Compare-and-swap: only move the row if it is still where it was read.
      // Of several simultaneous requests exactly one moves (and audits) it;
      // the others wait on the row, see it has moved, and skip (QA-04).
      const [swapped] = await tx
        .update(project)
        .set({ tenderSubStage: to })
        .where(and(eq(project.projectId, row.projectId), eq(project.tenderSubStage, current)))
        .returning({ projectId: project.projectId });
      if (!swapped) {
        result.skipped.push({ projectId: row.projectId, reason: 'Already moved by another request.' });
        continue;
      }

      await recordAudit(tx, {
        actor,
        action: 'Updated',
        projectId: row.projectId,
        projectNameSnapshot: row.projectName,
        changes: [
          {
            fieldKey: 'tenderSubStage',
            fieldLabel: 'Tender sub-stage',
            beforeValue: current,
            afterValue: to,
          },
        ],
      });

      result.moved.push({ projectId: row.projectId, from: current, to });
    }
  });

  return result;
}

/* ============================================================
 * ARCHIVE / RE-TENDER (bhaveshTask.md Tasks 4-6)
 * ============================================================ */

export const tenderArchiveSchema = z
  .object({
    projectIds: z.array(z.string().uuid()).min(1).max(100),
    /**
     * archive  — the tender completed: only allowed at Work Order Issued
     *            (the final sub-stage). Reached from the row's Archive
     *            button and from "Transfer to Next Stage" at that stage.
     * retender — the tender is abandoned for re-tendering: allowed at any
     *            sub-stage.
     */
    action: z.enum(['archive', 'retender']),
    remarks: z.string().trim().max(1000).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.action === 'retender' && (v.remarks ?? '').length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['remarks'],
        message: 'A reason (at least 3 characters) is required to re-tender a project.',
      });
    }
  });
export type TenderArchiveInput = z.infer<typeof tenderArchiveSchema>;

export interface TenderArchiveResult {
  archived: Array<{ projectId: string; type: TenderArchiveType; subStage: TenderSubStage }>;
  skipped: Array<{ projectId: string; reason: string }>;
}

/**
 * Move projects out of the active tender workflow into the Archived
 * section, as a completed tender (`archive`) or a re-tender (`retender`).
 *
 * Nothing is deleted or copied: the project row keeps every field and child
 * record, and only the tender_archive_* columns are stamped, so the full
 * tender — NIT, financials, documents, remarks, stage history in the audit
 * trail — stays available as the historical record. tender_sub_stage is left
 * as it was; the sub-stage at archiving is also copied to
 * tender_archived_sub_stage.
 *
 * Same contract as transferTenderSubStage: one transaction, rows that
 * cannot be archived are skipped with a reason rather than failing the
 * batch, and PDs only reach their own division. Rows are locked FOR UPDATE
 * and the UPDATE re-checks `tender_archived_at IS NULL`, so a double click
 * or two users acting at once archive a project once — the second request
 * reports it as already archived instead of overwriting the first record.
 */
export async function archiveTenderProjects(
  input: TenderArchiveInput,
  actor: AuditActor,
  pdDivisionId: number | null = null,
): Promise<TenderArchiveResult> {
  const type: TenderArchiveType = input.action === 'archive' ? 'Work Order Issued' : 'Re-tendered';
  const remarks = input.remarks && input.remarks.length > 0 ? input.remarks : null;
  const result: TenderArchiveResult = { archived: [], skipped: [] };
  const ids = [...new Set(input.projectIds)];

  await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        projectId: project.projectId,
        projectName: project.projectName,
        divisionId: project.divisionId,
        projectStageV2: project.projectStageV2,
        tenderSubStage: project.tenderSubStage,
        tenderArchivedAt: project.tenderArchivedAt,
        tenderArchiveType: project.tenderArchiveType,
      })
      .from(project)
      .where(inArray(project.projectId, ids))
      .for('update');

    const foundIds = new Set(rows.map((r) => r.projectId));
    for (const id of ids) {
      if (!foundIds.has(id)) result.skipped.push({ projectId: id, reason: 'Project not found' });
    }

    for (const row of rows) {
      if (pdDivisionId !== null && row.divisionId !== pdDivisionId) {
        result.skipped.push({ projectId: row.projectId, reason: 'Project not found' });
        continue;
      }
      if (row.tenderArchivedAt !== null) {
        result.skipped.push({
          projectId: row.projectId,
          reason: `"${row.projectName}" is already archived (${row.tenderArchiveType ?? 'archived'}).`,
        });
        continue;
      }
      if (row.projectStageV2 !== 'Tender' || !row.tenderSubStage) {
        result.skipped.push({
          projectId: row.projectId,
          reason: `"${row.projectName}" is not in the Tender workflow.`,
        });
        continue;
      }
      const subStage = row.tenderSubStage as TenderSubStage;
      if (input.action === 'archive' && subStage !== FINAL_TENDER_SUB_STAGE) {
        result.skipped.push({
          projectId: row.projectId,
          reason: `"${row.projectName}" is at ${subStage}; only projects at ${FINAL_TENDER_SUB_STAGE} can be archived. Use Re-tender to archive an unfinished tender.`,
        });
        continue;
      }

      const [updated] = await tx
        .update(project)
        .set({
          tenderArchivedAt: sql`now()`,
          tenderArchiveType: type,
          tenderArchivedSubStage: subStage,
          tenderArchiveRemarks: remarks,
          tenderArchivedBy: actor.userId,
          tenderArchivedByLabel: actor.username.slice(0, 60),
          tenderArchiveRetainUntil: sql`(CURRENT_DATE + make_interval(years => ${TENDER_ARCHIVE_RETENTION_YEARS}))::date`,
        })
        .where(and(eq(project.projectId, row.projectId), isNull(project.tenderArchivedAt)))
        .returning();
      if (!updated) {
        // Lost a race the row lock should have prevented; report, don't overwrite.
        result.skipped.push({ projectId: row.projectId, reason: `"${row.projectName}" is already archived.` });
        continue;
      }

      await recordAudit(tx, {
        actor,
        action: 'Updated',
        projectId: row.projectId,
        projectNameSnapshot: row.projectName,
        changes: diffProject(
          {
            tenderArchiveType: null,
            tenderArchivedSubStage: null,
            tenderArchiveRemarks: null,
            tenderArchivedAt: null,
            tenderArchiveRetainUntil: null,
          },
          {
            tenderArchiveType: updated.tenderArchiveType,
            tenderArchivedSubStage: updated.tenderArchivedSubStage,
            tenderArchiveRemarks: updated.tenderArchiveRemarks,
            tenderArchivedAt: updated.tenderArchivedAt,
            tenderArchiveRetainUntil: updated.tenderArchiveRetainUntil,
          },
        ),
      });

      result.archived.push({ projectId: row.projectId, type, subStage });
    }
  });

  return result;
}

/* ============================================================
 * NIT DETAILS (NIT_addition_instructions.md)
 * ============================================================ */

export const updateProjectNitSchema = z.object({
  nitNumber: z.string().min(1).max(80).nullable(),
  nitDate: isoDate().nullable(),
});
export type UpdateProjectNitInput = z.infer<typeof updateProjectNitSchema>;

/**
 * NIT Number + NIT Date editor (Tender Dashboard → NIT Published rows).
 *
 * Enforced rules (§1, §2, §4 of the spec):
 *   - Project must be in the Tender stage AND at the NIT Published sub-stage.
 *   - Both fields may be cleared back to NULL — the transfer service checks
 *     for non-null values before allowing a step forward.
 *   - Standard PD division scoping.
 *
 * Audit-logged just like a normal update.
 */
export async function updateProjectNit(
  projectId: string,
  input: UpdateProjectNitInput,
  actor: AuditActor,
  pdDivisionId: number | null = null,
): Promise<ProjectDetail> {
  const post = await db.transaction(async (tx) => {
    const [pre] = await tx
      .select()
      .from(project)
      .where(eq(project.projectId, projectId))
      .limit(1);
    if (!pre) {
      throw new HttpError(404, 'PROJECT_NOT_FOUND', `Project ${projectId} does not exist`);
    }
    if (pdDivisionId !== null && pre.divisionId !== pdDivisionId) {
      throw new HttpError(404, 'PROJECT_NOT_FOUND', `Project ${projectId} does not exist`);
    }
    if (pre.projectStageV2 !== 'Tender' || pre.tenderSubStage !== 'NIT Published') {
      throw new HttpError(
        400,
        'NIT_STAGE_REQUIRED',
        'NIT details can only be edited while the project is at the NIT Published sub-stage.',
      );
    }
    if (pre.tenderArchivedAt !== null) {
      throw new HttpError(
        409,
        'TENDER_ARCHIVED',
        'This tender has been archived; its NIT details are kept as a historical record and can no longer be edited.',
      );
    }

    const [updated] = await tx
      .update(project)
      .set({ nitNumber: input.nitNumber, nitDate: input.nitDate })
      .where(eq(project.projectId, projectId))
      .returning();
    if (!updated) throw new Error('project update did not return a row');

    const changes = diffProject(
      { nitNumber: pre.nitNumber, nitDate: pre.nitDate },
      { nitNumber: updated.nitNumber, nitDate: updated.nitDate },
    );
    if (changes.length > 0) {
      await recordAudit(tx, {
        actor,
        action: 'Updated',
        projectId,
        projectNameSnapshot: updated.projectName,
        changes,
      });
    }
    return updated;
  });

  return getProject(post.projectId);
}
