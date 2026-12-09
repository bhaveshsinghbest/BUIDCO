import type { FetchBaseQueryError } from '@reduxjs/toolkit/query/react';
import { api } from '../api';
import type {
  CursorPage,
  ItemsResponse,
  MoM,
  MoMActionPoint,
  MoMActionPointUpsertPayload,
  MoMDetail,
  MoMUpsertPayload,
} from '../../types/api';

/** Caps the cursor walk in listAllMom (100 meetings a page). */
const MOM_LIST_MAX_PAGES = 50;

export interface ListMomQuery {
  limit?: number;
  cursor?: string;
  projectId?: string;
}

export const momApi = api.injectEndpoints({
  endpoints: (build) => ({
    listMom: build.query<CursorPage<MoM>, ListMomQuery | void>({
      query: (args) => ({ url: 'mom', params: (args ?? {}) as Record<string, unknown> }),
      providesTags: (result) =>
        result
          ? [
              ...result.items.map((m) => ({ type: 'Mom', id: m.momId }) as const),
              { type: 'Mom' as const, id: 'LIST' },
            ]
          : [{ type: 'Mom' as const, id: 'LIST' }],
    }),
    /**
     * Every meeting, across all pages. The list page asked for one page of 50
     * and stopped, so the 51st meeting onward never appeared on screen.
     */
    listAllMom: build.query<ItemsResponse<MoM>, Pick<ListMomQuery, 'projectId'> | void>({
      async queryFn(arg, _api, _extra, baseQuery) {
        const items: MoM[] = [];
        let cursor: string | null = null;
        for (let page = 0; page < MOM_LIST_MAX_PAGES; page++) {
          const res = await baseQuery({
            url: 'mom',
            params: { ...(arg ?? {}), limit: 100, ...(cursor ? { cursor } : {}) },
          });
          if (res.error) return { error: res.error as FetchBaseQueryError };
          const data = res.data as CursorPage<MoM>;
          items.push(...data.items);
          cursor = data.nextCursor;
          if (!cursor) break;
        }
        return { data: { items } };
      },
      providesTags: (result) => [
        ...(result?.items ?? []).map((m) => ({ type: 'Mom', id: m.momId }) as const),
        { type: 'Mom' as const, id: 'LIST' },
      ],
    }),
    getMom: build.query<MoMDetail, number>({
      query: (momId) => `mom/${momId}`,
      providesTags: (_res, _err, momId) => [{ type: 'Mom', id: momId }],
    }),
    createMom: build.mutation<MoM, MoMUpsertPayload>({
      query: (body) => ({ url: 'mom', method: 'POST', body }),
      invalidatesTags: [{ type: 'Mom', id: 'LIST' }],
    }),
    updateMom: build.mutation<MoM, { momId: number; body: MoMUpsertPayload }>({
      query: ({ momId, body }) => ({ url: `mom/${momId}`, method: 'PATCH', body }),
      invalidatesTags: (_res, _err, arg) => [
        { type: 'Mom', id: arg.momId },
        { type: 'Mom', id: 'LIST' },
      ],
    }),
    deleteMom: build.mutation<void, number>({
      query: (momId) => ({ url: `mom/${momId}`, method: 'DELETE' }),
      invalidatesTags: (_res, _err, momId) => [
        { type: 'Mom', id: momId },
        { type: 'Mom', id: 'LIST' },
      ],
    }),

    listMomActionPoints: build.query<ItemsResponse<MoMActionPoint>, number>({
      query: (momId) => `mom/${momId}/action-points`,
      providesTags: (_res, _err, momId) => [{ type: 'MomAction', id: momId }],
    }),
    createMomActionPoint: build.mutation<
      MoMActionPoint,
      { momId: number; body: MoMActionPointUpsertPayload }
    >({
      query: ({ momId, body }) => ({
        url: `mom/${momId}/action-points`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_res, _err, arg) => [
        { type: 'MomAction', id: arg.momId },
        { type: 'Mom', id: arg.momId },
      ],
    }),
    updateMomActionPoint: build.mutation<
      MoMActionPoint,
      { momId: number; actionId: number; body: MoMActionPointUpsertPayload }
    >({
      query: ({ momId, actionId, body }) => ({
        url: `mom/${momId}/action-points/${actionId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: (_res, _err, arg) => [
        { type: 'MomAction', id: arg.momId },
        { type: 'Mom', id: arg.momId },
      ],
    }),
    deleteMomActionPoint: build.mutation<void, { momId: number; actionId: number }>({
      query: ({ momId, actionId }) => ({
        url: `mom/${momId}/action-points/${actionId}`,
        method: 'DELETE',
      }),
      invalidatesTags: (_res, _err, arg) => [
        { type: 'MomAction', id: arg.momId },
        { type: 'Mom', id: arg.momId },
      ],
    }),
  }),
  overrideExisting: false,
});

export const {
  useListMomQuery,
  useListAllMomQuery,
  useGetMomQuery,
  useCreateMomMutation,
  useUpdateMomMutation,
  useDeleteMomMutation,
  useListMomActionPointsQuery,
  useCreateMomActionPointMutation,
  useUpdateMomActionPointMutation,
  useDeleteMomActionPointMutation,
} = momApi;
