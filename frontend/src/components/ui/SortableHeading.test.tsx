import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useTableSort } from '../../hooks/useTableSort';
import { ariaSortOf, sortRows } from '../../lib/tableSort';
import { nameFromColumn } from '../../lib/a11y';
import { SortableHeading } from './SortableHeading';

/** A minimal table wired exactly like the dashboard tables. */
function Harness({ rows }: { rows: Array<{ id: string; amount: number | null }> }): JSX.Element {
  const { sort, toggleSort, directionOf } = useTableSort<'amount'>();
  const sorted = sortRows(rows, sort, (r) => r.amount);
  return (
    <table>
      <thead>
        <tr>
          <th aria-sort={ariaSortOf(directionOf('amount'))}>
            <div>
              <SortableHeading label="Amount" direction={directionOf('amount')} onToggle={() => toggleSort('amount')} />
            </div>
            <input ref={nameFromColumn} />
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => (
          <tr key={r.id}>
            <td>{r.id}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const order = (): string[] => screen.getAllByRole('cell').map((c) => c.textContent ?? '');

describe('SortableHeading', () => {
  const rows = [
    { id: 'b', amount: 20 },
    { id: 'none', amount: null },
    { id: 'a', amount: 5 },
    { id: 'c', amount: 100 },
  ];

  it('cycles descending → ascending → default order on repeated clicks', () => {
    render(<Harness rows={rows} />);
    const header = screen.getByRole('columnheader');
    const button = screen.getByRole('button', { name: /Amount/ });

    expect(order()).toEqual(['b', 'none', 'a', 'c']);
    expect(header).toHaveAttribute('aria-sort', 'none');

    fireEvent.click(button);
    expect(order()).toEqual(['c', 'b', 'a', 'none']);
    expect(header).toHaveAttribute('aria-sort', 'descending');

    fireEvent.click(button);
    expect(order()).toEqual(['a', 'b', 'c', 'none']);
    expect(header).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(button);
    expect(order()).toEqual(['b', 'none', 'a', 'c']);
    expect(header).toHaveAttribute('aria-sort', 'none');

    // …and the cycle repeats.
    fireEvent.click(button);
    expect(order()).toEqual(['c', 'b', 'a', 'none']);
  });

  it('shows the state on the icon and the next action in the tooltip', () => {
    const { container, rerender } = render(<SortableHeading label="Delay" direction={null} onToggle={() => {}} />);
    expect(container.querySelector('[data-sort-icon]')).toHaveAttribute('data-sort-icon', 'none');
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Sort descending');

    rerender(<SortableHeading label="Delay" direction="desc" onToggle={() => {}} />);
    expect(container.querySelector('[data-sort-icon]')).toHaveAttribute('data-sort-icon', 'desc');
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Sort ascending');

    rerender(<SortableHeading label="Delay" direction="asc" onToggle={() => {}} />);
    expect(container.querySelector('[data-sort-icon]')).toHaveAttribute('data-sort-icon', 'asc');
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Clear sorting (restore default order)');
  });

  it('does not let the click reach a clickable parent row', () => {
    const onRowClick = vi.fn();
    const onToggle = vi.fn();
    render(
      <div onClick={onRowClick}>
        <SortableHeading label="Status" direction={null} onToggle={onToggle} />
      </div>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('keeps the header filter named after the column (no icon text leaks in)', () => {
    render(<Harness rows={rows} />);
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-label', 'Filter by Amount');
  });
});
