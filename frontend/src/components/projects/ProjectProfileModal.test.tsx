import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectProfileModal } from './ProjectProfileModal';

const mocks = vi.hoisted(() => ({ lifecycleModule: 'TENDER' as string }));

const empty = { data: undefined, isLoading: false, isError: false };
vi.mock('../../app/api/lookupsApi', () => ({
  useGetLookupsQuery: () => ({ data: { sectors: [], divisions: [], regions: [], schemes: [] }, isLoading: false }),
}));
vi.mock('../../app/api/projectsApi', () => ({
  useGetProjectQuery: () => ({
    data: {
      projectId: 'p-1',
      projectName: 'Gaya Storm Water Drainage',
      lifecycleModule: mocks.lifecycleModule,
      status: 'In Progress',
      priority: 'High',
      schemes: [],
      omApplicable: false,
    },
    isLoading: false,
  }),
}));
vi.mock('../../app/api/cosEotApi', () => ({ useListCosEotForProjectQuery: () => empty }));
vi.mock('../../app/api/mgmtActionsApi', () => ({ useListMgmtActionsForProjectQuery: () => empty }));
vi.mock('../../app/api/fundsUcApi', () => ({ useGetFundsUcByProjectQuery: () => empty }));
vi.mock('../../app/api/preTenderApi', () => ({ useGetPreTenderHistoryQuery: () => empty }));

function open(props: { onClose: () => void; onBack?: () => void; showPreTenderHistory?: boolean }) {
  render(
    <MemoryRouter>
      <ProjectProfileModal projectId="p-1" {...props} />
    </MemoryRouter>,
  );
}

const back = (): void => {
  fireEvent.click(screen.getByTestId('profile-back'));
};

describe('ProjectProfileModal — Back', () => {
  beforeEach(() => {
    mocks.lifecycleModule = 'TENDER';
  });

  it('shows Back at the left of the header, before the title', () => {
    open({ onClose: vi.fn() });
    const button = screen.getByRole('button', { name: 'Back' });
    const title = screen.getByRole('heading', { level: 2, name: 'Gaya Storm Water Drainage' });
    expect(button.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('returns to the listing underneath: closes just this dialog', () => {
    const onClose = vi.fn();
    open({ onClose });
    back();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('returns to the screen it was opened from when the caller says where that is', () => {
    const onClose = vi.fn();
    const onBack = vi.fn();
    open({ onClose, onBack });
    back();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('steps back from the Pre-Tender History tab to the profile first', () => {
    const onClose = vi.fn();
    open({ onClose, showPreTenderHistory: true });
    fireEvent.click(screen.getByRole('tab', { name: /Pre-Tender History/ }));
    expect(screen.getByRole('tab', { name: /Pre-Tender History/ })).toHaveAttribute('aria-selected', 'true');

    back();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Project Profile' })).toHaveAttribute('aria-selected', 'true');

    back();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes the field customiser before leaving the dialog', () => {
    const onClose = vi.fn();
    open({ onClose });
    fireEvent.click(screen.getByRole('button', { name: /Customise/ }));
    expect(screen.getByRole('textbox', { name: 'Search project fields' })).toBeInTheDocument();

    back();
    expect(screen.queryByRole('textbox', { name: 'Search project fields' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
