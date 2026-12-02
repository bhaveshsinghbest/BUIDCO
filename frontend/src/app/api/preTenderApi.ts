import { api } from '../api';
import type {
  BoqDocument,
  CreatePreTenderPayload,
  MoveResult,
  PreTenderFieldKey,
  PreTenderHistory,
  PreTenderProject,
  PreTenderStageKey,
} from '../../types/preTender';

/**
 * Pre-Tender Dashboard (backend routes/preTender.ts). Every write invalidates
 * the whole 'PreTender' tag (list + any open history); creating and
 * transferring also invalidate the project list and KPIs, so the Tender
 * Dashboard's counts refresh as soon as a project moves into it.
 */
export const preTenderApi = api.injectEndpoints({
  endpoints: (build) => ({
    listPreTenderProjects: build.query<{ items: PreTenderProject[] }, void>({
      query: () => 'pre-tender/projects',
      providesTags: [{ type: 'PreTender', id: 'LIST' }],
    }),

    getPreTenderHistory: build.query<PreTenderHistory, string>({
      query: (projectId) => `pre-tender/projects/${projectId}/history`,
      providesTags: (_r, _e, id) => [{ type: 'PreTender', id }],
    }),

    createPreTenderProject: build.mutation<{ projectId: string }, CreatePreTenderPayload>({
      query: (body) => ({ url: 'pre-tender/projects', method: 'POST', body }),
      invalidatesTags: ['PreTender', { type: 'ProjectList', id: 'LIST' }, 'Kpis', 'Audit'],
    }),

    savePreTenderFields: build.mutation<void, { projectId: string; fields: Partial<Record<PreTenderFieldKey, string>> }>({
      query: ({ projectId, fields }) => ({ url: `pre-tender/projects/${projectId}/fields`, method: 'PATCH', body: { fields } }),
      invalidatesTags: ['PreTender', 'Audit'],
    }),

    savePreTenderRemarks: build.mutation<void, { projectId: string; remarks: string | null }>({
      query: ({ projectId, remarks }) => ({ url: `pre-tender/projects/${projectId}/remarks`, method: 'PATCH', body: { remarks } }),
      invalidatesTags: (_r, _e, arg) => ['PreTender', { type: 'Project', id: arg.projectId }, { type: 'ProjectList', id: 'LIST' }, 'Audit'],
    }),

    transferPreTenderStage: build.mutation<
      MoveResult,
      { projectIds: string[]; direction: 'next' | 'previous' | 'sendBack'; remarks?: string; fromStage?: PreTenderStageKey }
    >({
      query: (body) => ({ url: 'pre-tender/transfer', method: 'POST', body }),
      invalidatesTags: ['PreTender', 'Audit'],
    }),

    transferPreTenderToTender: build.mutation<MoveResult, { projectIds: string[] }>({
      query: ({ projectIds }) => ({ url: 'pre-tender/transfer-to-tender', method: 'POST', body: { projectIds, confirm: true } }),
      invalidatesTags: ['PreTender', 'Project', { type: 'ProjectList', id: 'LIST' }, 'Kpis', 'Audit'],
    }),

    uploadPreTenderBoq: build.mutation<BoqDocument, { projectId: string; file: File }>({
      query: ({ projectId, file }) => ({
        url: `pre-tender/projects/${projectId}/documents`,
        method: 'POST',
        params: { fileName: file.name },
        headers: { 'Content-Type': 'application/pdf' },
        body: file,
      }),
      invalidatesTags: ['PreTender', 'Audit'],
    }),
  }),
  overrideExisting: false,
});

export const {
  useListPreTenderProjectsQuery,
  useGetPreTenderHistoryQuery,
  useCreatePreTenderProjectMutation,
  useSavePreTenderFieldsMutation,
  useSavePreTenderRemarksMutation,
  useTransferPreTenderStageMutation,
  useTransferPreTenderToTenderMutation,
  useUploadPreTenderBoqMutation,
} = preTenderApi;
