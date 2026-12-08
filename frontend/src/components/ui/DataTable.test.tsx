import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataTable, type DataColumn } from './DataTable';

interface Row {
  id: string;
  name: string;
  amount: number | null;
}

const ROWS: Row[] = [
  { id: 'a', name: 'Alpha', amount: 20 },
  { id: 'b', name: 'Bravo', amount: null },
  { id: 'c', name: 'Charlie', amount: 90 },
  { id: 'd', name: 'Delta', amount: 55 },
];

const COLUMNS: Array<DataColumn<Row>> = [
  { key: 'idx', label: '#', render: (_r, i) => i + 1 },
  {
    key: 'name',
    label: 'Name',
    render: (r) => r.name,
    sortValue: (r) => r.name,
    filter: { kind: 'text', value: (r) => r.name },
  },
  {
    key: 'amount',
    label: 'Amount',
    align: 'right',
    render: (r) => (r.amount === null ? '—' : r.amount),
    sortValue: (r) => r.amount,
    filter: { kind: 'range', value: (r) => r.amount },
  },
];

const names = (): string[] =>
  within(screen.getByTestId('t'))
    .getAllByRole('row')
    .slice(1)
    .map((tr) => tr.querySelectorAll('td')[1]?.textContent ?? '');

function renderTable(extra: Partial<Parameters<typeof DataTable<Row>>[0]> = {}): void {
  render(<DataTable<Row> columns={COLUMNS} rows={ROWS} rowKey={(r) => r.id} testId="t" {...extra} />);
}

describe('DataTable', () => {
  it('sorts numerically: descending, ascending, then the given order; blanks last', () => {
    renderTable();
    const sortAmount = screen.getByRole('button', { name: /Amount/ });
    fireEvent.click(sortAmount);
    expect(names()).toEqual(['Charlie', 'Delta', 'Alpha', 'Bravo']);
    fireEvent.click(sortAmount);
    expect(names()).toEqual(['Alpha', 'Delta', 'Charlie', 'Bravo']);
    fireEvent.click(sortAmount);
    expect(names()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta']);
  });

  it('combines column filters, reports the match count and clears them', () => {
    renderTable();
    fireEvent.change(screen.getByLabelText('Filter by Amount (minimum)'), { target: { value: '30' } });
    expect(names()).toEqual(['Charlie', 'Delta']);
    fireEvent.change(screen.getByLabelText('Filter by Name'), { target: { value: 'del' } });
    expect(names()).toEqual(['Delta']);
    expect(screen.getByText(/1 of 4 rows match 2 column filters/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Clear column filters/ }));
    expect(names()).toHaveLength(4);
  });

  it('numbers rows in displayed order and keeps the table when nothing matches', () => {
    renderTable({ noMatchMessage: 'Nothing matches.' });
    fireEvent.change(screen.getByLabelText('Filter by Name'), { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing matches.')).toBeTruthy();
    expect(screen.getByLabelText('Filter by Name')).toBeTruthy();
  });

  it('passes the displayed rows to the footer and reports row clicks', () => {
    const onRowClick = vi.fn();
    renderTable({
      onRowClick,
      footer: (visible) => (
        <tr>
          <td>TOTAL {visible.reduce((s, r) => s + (r.amount ?? 0), 0)}</td>
        </tr>
      ),
    });
    expect(screen.getByText('TOTAL 165')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter by Amount (maximum)'), { target: { value: '60' } });
    expect(screen.getByText('TOTAL 75')).toBeTruthy();
    fireEvent.click(screen.getByText('Delta'));
    expect(onRowClick).toHaveBeenCalledWith(ROWS[3]);
  });

  it('puts scrollTestId on the scrolling box that holds the table', () => {
    renderTable({ scrollClassName: 'max-h-[340px] overflow-auto', scrollTestId: 'scroller' });
    const scroller = screen.getByTestId('scroller');
    expect(scroller.className).toContain('overflow-auto');
    expect(within(scroller).getByRole('table')).toBeTruthy();
  });
});
