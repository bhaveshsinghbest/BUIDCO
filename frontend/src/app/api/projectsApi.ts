import type { FetchBaseQueryError } from '@reduxjs/toolkit/query/react';
import { api } from '../api';
import type {
  CursorPage,
  ItemsResponse,
  MilestoneHistoryPoint,
  PhysicalHistoryPoint,
  ProjectDetail,
  ProjectListItem,
  ProjectUpsertPayload,
  TenderArchiveType,
  TenderSubStage,
} from '../../types/api';

export interface TenderTransferPayload {
  projectIds: string[];
  direction: 'next' | 'prev';
  /** The sub-stage on screen; the server skips projects that already moved. */
  fromSubStage?: TenderSubStage;
}

export interface TenderTransferResponse {
  moved: Array<{ projectId: string; from: TenderSubStage; to: TenderSubStage }>;
  skipped: Array<{ projectId: string; reason: string }>;
}

/**
 * bhaveshTask.md Tasks 4-6. `archive` = tender completed (Work Order Issued
 * only); `retender` = tender abandoned (any sub-stage, reason required).
 */
export interface TenderArchivePayload {
  projectIds: string[];
  action: 'archive' | 'retender';
  remarks?: string;
}

export interface TenderArchiveResponse {
  archived: Array<{ projectId: string; type: TenderArchiveType; subStage: TenderSubStage }>;
  skipped: Array<{ projectId: string; reason: string }>;
}

/**
 * Which projects /projects returns (backend listProjectsQuery.scope):
 *   portfolio       default — everything except Tender-Dashboard-only (MMSVY) projects
 *   tender          the Tender Dashboard's active workflow, MMSVY included, archived excluded
 *   tender-archive  archived / re-tendered projects
 */
export type ProjectListScope = 'portfolio' | 'tender' | 'tender-archive';

/** The Tender Dashboard reads its whole set; this caps a runaway paging loop. */
const TENDER_LIST_MAX_PAGES = 50;

export interface UpdateProjectNitPayload {
  projectId: string;
  body: {
    nitNumber: string | null;
    nitDate: string | null;
  };
}

export interface ListProjectsQuery {
  limit?: number;
  cursor?: string;
  /** Row offset — jumps straight to a page (First/Last/page number). Overrides `cursor`. */
  offset?: number;
  priority?: string;
  status?: string;
  /** Filters on the new project_stage_v2 column (Phase A §3.2). */
  projectStage?: string;
  contractType?: string;
  divisionId?: number;
  regionId?: number;
  sectorId?: number;
  schemeId?: number;
  search?: string;
  scope?: ProjectListScope;
}

export const projectsApi = api.injectEndpoints({
  endpoints: (build) => ({
    listProjects: build.query<CursorPage<ProjectListItem>, ListProjectsQuery | void>({
      query: (args) => ({ url: 'projects', params: (args ?? {}) as Record<string, unknown> }),
      providesTags: (result) =>
        result
          ? [
              ...result.items.map(
                (p) => ({ type: 'Project', id: p.projectId }) as const,
              ),
              { type: 'ProjectList' as const, id: 'LIST' },
            ]
          : [{ type: 'ProjectList' as const, id: 'LIST' }],
    }),

    /**
     * Every project in a Tender Dashboard scope, across all pages.
     *
     * The API pages at 100 rows. The dashboard used to ask for a single page
     * of 100, so once more than 100 projects were in tender the extra ones
     * silently vanished from every count and stage. This walks the cursor
     * until the server says there is no more.
     */
    listTenderProjects: build.query<ProjectListItem[], { scope: 'tender' | 'tender-archive' }>({
      async queryFn(arg, _api, _extra, baseQuery) {
        const items: ProjectListItem[] = [];
        let cursor: string | null = null;
        for (let page = 0; page < TENDER_LIST_MAX_PAGES; page++) {
          const res = await baseQuery({
            url: 'projects',
            params: { scope: arg.scope, limit: 100, ...(cursor ? { cursor } : {}) },
          });
          if (res.error) return { error: res.error as FetchBaseQueryError };
          const data = res.data as CursorPage<ProjectListItem>;
          items.push(...data.items);
          cursor = data.nextCursor;
          if (!cursor) break;
        }
        return { data: items };
      },
      providesTags: (result) => [
        ...(result ?? []).map((p) => ({ type: 'Project', id: p.projectId }) as const),
        { type: 'ProjectList' as const, id: 'LIST' },
      ],
    }),

    /**
     * Every project matching a filter set, across all pages.
     *
     * Pickers and drill-down lists asked for `limit: 100` once and stopped, so
     * with more than 100 projects the extras were silently missing from the
     * dropdown. This walks the cursor to the end, exactly as the Tender
     * Dashboard's list does.
     */
    listAllProjects: build.query<
      ItemsResponse<ProjectListItem>,
      Omit<ListProjectsQuery, 'limit' | 'cursor' | 'offset'> | void
    >({
      async queryFn(arg, _api, _extra, baseQuery) {
        const items: ProjectListItem[] = [];
        let cursor: string | null = null;
        for (let page = 0; page < TENDER_LIST_MAX_PAGES; page++) {
          const res = await baseQuery({
            url: 'projects',
            params: { ...(arg ?? {}), limit: 100, ...(cursor ? { cursor } : {}) },
          });
          if (res.error) return { error: res.error as FetchBaseQueryError };
          const data = res.data as CursorPage<ProjectListItem>;
          items.push(...data.items);
          cursor = data.nextCursor;
          if (!cursor) break;
        }
        return { data: { items } };
      },
      providesTags: (result) => [
        ...(result?.items ?? []).map((p) => ({ type: 'Project', id: p.projectId }) as const),
        { type: 'ProjectList' as const, id: 'LIST' },
      ],
    }),

    getProject: build.query<ProjectDetail, string>({
      query: (projectId) => `projects/${projectId}`,
      providesTags: (_res, _err, projectId) => [{ type: 'Project', id: projectId }],
    }),

    createProject: build.mutation<ProjectDetail, ProjectUpsertPayload>({
      query: (body) => ({ url: 'projects', method: 'POST', body }),
      invalidatesTags: [{ type: 'ProjectList', id: 'LIST' }, 'Kpis'],
    }),

    /**
     * Task 3 (bhaveshTask.md) — Import Project. `items` are already
     * validated and name-resolved client-side (Sector/Division/Scheme(s))
     * from the uploaded Excel file into the same shape createProject sends;
     * the server re-validates and inserts all rows in one transaction.
     */
    importProjects: build.mutation<ItemsResponse<ProjectDetail>, { items: ProjectUpsertPayload[] }>({
      query: (body) => ({ url: 'projects/import', method: 'POST', body }),
      invalidatesTags: [{ type: 'ProjectList', id: 'LIST' }, 'Kpis'],
    }),

    updateProject: build.mutation<
      ProjectDetail,
      { projectId: string; body: ProjectUpsertPayload }
    >({
      query: ({ projectId, body }) => ({ url: `projects/${projectId}`, method: 'PATCH', body }),
      invalidatesTags: (_res, _err, arg) => [
        { type: 'Project', id: arg.projectId },
        { type: 'ProjectList', id: 'LIST' },
        'Kpis',
      ],
      // Optimistic update — reflect the patch immediately, roll back on error.
      async onQueryStarted({ projectId, body }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          projectsApi.util.updateQueryData('getProject', projectId, (draft) => {
            Object.assign(draft, body);
          }),
        );
        try {
          await queryFulfilled;
        } catch {
          patch.undo();
        }
      },
    }),

    deleteProject: build.mutation<void, string>({
      query: (projectId) => ({ url: `projects/${projectId}`, method: 'DELETE' }),
      invalidatesTags: (_res, _err, projectId) => [
        { type: 'Project', id: projectId },
        { type: 'ProjectList', id: 'LIST' },
        'Kpis',
        'Audit',
      ],
    }),

    getPhysicalHistory: build.query<ItemsResponse<PhysicalHistoryPoint>, string>({
      query: (projectId) => `projects/${projectId}/physical-history`,
      providesTags: (_res, _err, projectId) => [{ type: 'PhysicalHistory', id: projectId }],
    }),

    getMilestoneHistory: build.query<ItemsResponse<MilestoneHistoryPoint>, string>({
      query: (projectId) => `projects/${projectId}/milestone-history`,
      providesTags: (_res, _err, projectId) => [{ type: 'MilestoneHistory', id: projectId }],
    }),

    /**
     * Tender_Dashboard.md §7 — bulk-advance/reverse selected projects in
     * the tender workflow. Response reports both `moved` and `skipped`
     * so the modal can show partial-success details.
     */
    transferTender: build.mutation<TenderTransferResponse, TenderTransferPayload>({
      query: (body) => ({ url: 'projects/tender-transfer', method: 'POST', body }),
      invalidatesTags: (res) => {
        const tags: Array<
          { type: 'Project'; id: string } | { type: 'ProjectList'; id: 'LIST' } | 'Kpis' | 'Audit'
        > = [{ type: 'ProjectList', id: 'LIST' }, 'Kpis', 'Audit'];
        for (const m of res?.moved ?? []) {
          tags.push({ type: 'Project', id: m.projectId });
        }
        return tags;
      },
    }),

    /**
     * bhaveshTask.md Tasks 4-6 — archive (after Work Order Issued) or
     * re-tender. Like transferTender, rows that cannot be archived come back
     * in `skipped` with a reason instead of failing the whole request.
     */
    archiveTender: build.mutation<TenderArchiveResponse, TenderArchivePayload>({
      query: (body) => ({ url: 'projects/tender-archive', method: 'POST', body }),
      invalidatesTags: (res) => {
        const tags: Array<{ type: 'Project'; id: string } | { type: 'ProjectList'; id: 'LIST' } | 'Audit'> = [
          { type: 'ProjectList', id: 'LIST' },
          'Audit',
        ];
        for (const a of res?.archived ?? []) tags.push({ type: 'Project', id: a.projectId });
        return tags;
      },
    }),

    /**
     * NIT_addition_instructions.md §1 — update NIT Number + NIT Date for
     * a project. Backend rejects unless the project is at Tender / NIT
     * Published; the UI only surfaces this control in that view.
     */
    updateProjectNit: build.mutation<ProjectDetail, UpdateProjectNitPayload>({
      query: ({ projectId, body }) => ({
        url: `projects/${projectId}/nit`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: (_res, _err, arg) => [
        { type: 'Project', id: arg.projectId },
        { type: 'ProjectList', id: 'LIST' },
        'Audit',
      ],
    }),
  }),
  overrideExisting: false,
});

export const {
  useListProjectsQuery,
  useLazyListProjectsQuery,
  useListTenderProjectsQuery,
  useListAllProjectsQuery,
  useArchiveTenderMutation,
  useGetProjectQuery,
  useCreateProjectMutation,
  useImportProjectsMutation,
  useUpdateProjectMutation,
  useDeleteProjectMutation,
  useGetPhysicalHistoryQuery,
  useGetMilestoneHistoryQuery,
  useTransferTenderMutation,
  useUpdateProjectNitMutation,
} = projectsApi;
