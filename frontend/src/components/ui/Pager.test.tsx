import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Pager } from './Pager';

describe('Pager', () => {
  it('reports the range, page and total', () => {
    render(<Pager page={1} pageSize={50} total={97} shown={47} onPageChange={() => {}} noun="projects" />);
    expect(screen.getByText('51–97')).toBeInTheDocument();
    expect(screen.getByText('97')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  });

  it('disables First/Previous on page 1 and Next/Last on the last page', () => {
    const { rerender } = render(<Pager page={0} pageSize={50} total={97} shown={50} onPageChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'First page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
    rerender(<Pager page={1} pageSize={50} total={97} shown={47} onPageChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Last page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'First page' })).toBeEnabled();
  });

  it('asks for the right page index from each button', () => {
    const onPage = vi.fn();
    render(<Pager page={2} pageSize={25} total={97} shown={25} onPageChange={onPage} />);
    fireEvent.click(screen.getByRole('button', { name: 'First page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Last page' }));
    expect(onPage.mock.calls.map((c) => c[0])).toEqual([0, 1, 3, 3]);
  });

  it('disables every navigation button while a page is loading', () => {
    render(<Pager page={1} pageSize={25} total={97} shown={25} busy onPageChange={() => {}} />);
    for (const name of ['First page', 'Previous page', 'Next page', 'Last page']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });

  it('shows an empty message and hides the size selector when not wired', () => {
    render(<Pager page={0} pageSize={25} total={0} shown={0} onPageChange={() => {}} noun="records" />);
    expect(screen.getByText('No records')).toBeInTheDocument();
    expect(screen.queryByLabelText('Rows per page')).toBeNull();
  });
});
