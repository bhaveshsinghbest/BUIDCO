import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GeoTaggingSection } from './GeoTaggingSection';
import type { ProjectDraft } from '../../hooks/useProjectDraft';

const mocks = vi.hoisted(() => ({
  storage: 'local' as 'local' | 'uploadthing' | 'off',
  useUploadThing: vi.fn(),
  startUpload: vi.fn(async () => undefined),
  uploadLocal: vi.fn(() => ({ unwrap: async () => undefined })),
}));

vi.mock('../../lib/uploadthing', () => ({ useUploadThing: mocks.useUploadThing }));
vi.mock('../../app/hooks', () => ({ useAppDispatch: () => vi.fn(), useAppSelector: () => 'token' }));
vi.mock('../../app/api/geoPhotosApi', () => ({
  geoPhotosApi: { util: { invalidateTags: () => ({ type: 'noop' }) } },
  useCreateGeoPhotoUrlMutation: () => [vi.fn(), { isLoading: false }],
  useDeleteGeoPhotoMutation: () => [vi.fn(), { isLoading: false }],
  useGetPhotoUploadConfigQuery: () => ({ data: { storage: mocks.storage, maxBytes: 3_000_000 } }),
  useUploadGeoPhotoFileMutation: () => [mocks.uploadLocal, { isLoading: false }],
}));

const renderSection = (): HTMLInputElement => {
  const { container } = render(
    <GeoTaggingSection
      projectId="p1"
      draft={{} as ProjectDraft}
      setField={vi.fn()}
      photos={[]}
      onEnsureProjectSaved={async () => 'p1'}
    />,
  );
  return container.querySelector('input[type="file"]') as HTMLInputElement;
};

const choosePhoto = (input: HTMLInputElement): void => {
  fireEvent.change(input, { target: { files: [new File(['x'], 'site.png', { type: 'image/png' })] } });
};

describe('GeoTaggingSection upload routing', () => {
  beforeEach(() => {
    mocks.useUploadThing.mockReset();
    mocks.useUploadThing.mockReturnValue({ startUpload: mocks.startUpload, isUploading: false });
    mocks.startUpload.mockClear();
    mocks.uploadLocal.mockClear();
  });

  it.each(['local', 'off'] as const)('does not create the UploadThing client when storage is %s', (storage) => {
    mocks.storage = storage;
    renderSection();
    expect(mocks.useUploadThing).not.toHaveBeenCalled();
  });

  it('sends a chosen photo to this server when storage is local', async () => {
    mocks.storage = 'local';
    choosePhoto(renderSection());
    await waitFor(() => expect(mocks.uploadLocal).toHaveBeenCalledTimes(1));
    expect(mocks.startUpload).not.toHaveBeenCalled();
  });

  it('sends a chosen photo through UploadThing when that is the storage', async () => {
    mocks.storage = 'uploadthing';
    choosePhoto(renderSection());
    await waitFor(() => expect(mocks.startUpload).toHaveBeenCalledTimes(1));
    expect(mocks.startUpload).toHaveBeenCalledWith([expect.any(File)], { projectId: 'p1' });
    expect(mocks.uploadLocal).not.toHaveBeenCalled();
  });
});
