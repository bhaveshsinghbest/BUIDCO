/**
 * Shared tables (T-22): the grouped summary used for Scheme-wise and
 * By Sanctioning Agency, and the project-wise ledger with a "where is the
 * money?" bar on every row.
 *
 * Every column sorts (three-state, numeric for amounts) and filters
 * (bhaveshTask.md §13) through the shared DataTable; the order the caller
 * passes in is the default a third sort click returns to.
 */
import { aggregateFlow, cr, FUND_COLORS, fmtD, isUcRelevant, type FundGroup, type FundProject, type FundRow } from '../../lib/fundsUc';
import { cn } from '../../lib/utils';
import { DataTable, type DataColumn } from '../ui/DataTable';
import {
  amountColumn,
  dominantStageOf,
  MONEY_STAGE_OPTIONS,
  paidShareOf,
  UC_STATE_OPTIONS,
  ucDateOf,
  ucStateOf,
} from './fundColumns';
import { StageBar, StageLegend, thClass } from './fundsUi';

const td = 'px-3 py-[9px] text-[#111827]';

/** UC progress of a group: how many UC-relevant projects have sent one. */
function ucCountsOf(g: FundGroup): { sent: number; relevant: number } {
  const rel = g.rows.filter(isUcRelevant);
  return { sent: rel.filter(({ f }) => f.ucSent).length, relevant: rel.length };
}

const GROUP_UC_OPTIONS = ['All sent', 'Some not sent'] as const;

function groupColumns(labelHead: string): Array<DataColumn<FundGroup>> {
  return [
    {
      key: 'name',
      label: labelHead,
      render: (g) => g.name,
      cellClassName: 'whitespace-nowrap font-bold',
      sortValue: (g) => g.name,
      filter: { kind: 'text', value: (g) => g.name },
    },
    {
      key: 'n',
      label: 'Projects',
      align: 'right',
      render: (g) => g.agg.n,
      sortValue: (g) => g.agg.n,
      filter: { kind: 'range', value: (g) => g.agg.n },
    },
    amountColumn<FundGroup>('sanctioned', 'Sanctioned', (g) => g.agg.sanctioned),
    amountColumn<FundGroup>('relUDHD', 'Released to UDHD', (g) => g.agg.relUDHD),
    amountColumn<FundGroup>('received', 'Received by BUIDCo', (g) => g.agg.received),
    amountColumn<FundGroup>('paid', 'Paid by BUIDCo', (g) => g.agg.paid),
    amountColumn<FundGroup>('balance', 'Balance with BUIDCo', (g) => g.agg.balance, {
      cellClassName: 'font-bold',
      cellStyle: () => ({ color: FUND_COLORS.balance }),
    }),
    amountColumn<FundGroup>('withUDHD', 'Lying with UDHD', (g) => g.agg.withUDHD, {
      cellStyle: () => ({ color: FUND_COLORS.lyingUDHD }),
    }),
    amountColumn<FundGroup>('yet', 'Yet to release', (g) => g.agg.yetToRelease, { cellClassName: 'text-[#B45309]' }),
    {
      key: 'where',
      label: 'Where is the money?',
      render: (g) => <StageBar f={g.agg} />,
      // Sort: share already paid out. Filter: where most of it sits.
      sortValue: (g) => paidShareOf(g.agg),
      filter: { kind: 'select', value: (g) => dominantStageOf(g.agg), options: MONEY_STAGE_OPTIONS, blankLabel: '—' },
    },
    {
      key: 'uc',
      label: 'UC',
      render: (g) => {
        const { sent, relevant } = ucCountsOf(g);
        return relevant > 0 ? `${sent}/${relevant} sent` : '—';
      },
      cellClassName: 'whitespace-nowrap font-semibold',
      cellStyle: (g) => {
        const { sent, relevant } = ucCountsOf(g);
        return { color: relevant > 0 && sent < relevant ? '#B91C1C' : '#15803D' };
      },
      // Sort: share of UCs sent; groups with no UC due sort last.
      sortValue: (g) => {
        const { sent, relevant } = ucCountsOf(g);
        return relevant > 0 ? sent / relevant : null;
      },
      filter: {
        kind: 'select',
        value: (g) => {
          const { sent, relevant } = ucCountsOf(g);
          return relevant === 0 ? null : sent === relevant ? 'All sent' : 'Some not sent';
        },
        options: GROUP_UC_OPTIONS,
        blankLabel: '—',
      },
    },
  ];
}

export function GroupTable({
  groups,
  labelHead,
  total,
  onPick,
}: {
  groups: readonly FundGroup[];
  labelHead: string;
  total: FundGroup;
  /** Row click → select that group (Scheme-wise only). */
  onPick?: ((name: string) => void) | undefined;
}): JSX.Element {
  const columns = groupColumns(labelHead);

  /**
   * The pinned TOTAL line adds up the groups on screen, so it stays true
   * while a column filter hides some; with none hidden it is the page's
   * own total.
   */
  const totalRow = (visible: FundGroup[]): JSX.Element => {
    const tot: FundGroup =
      visible.length === groups.length ? total : { name: 'TOTAL', rows: visible.flatMap((g) => g.rows), agg: aggregateFlow(visible.flatMap((g) => g.rows)) };
    return (
      <tr className="border-b border-[#F3F4F6] bg-[#F3F4F6] font-extrabold" data-testid="group-total">
        {columns.map((c) => (
          <td
            key={c.key}
            className={cn(td, c.align === 'right' && 'text-right tabular-nums', c.cellClassName)}
            style={c.cellStyle?.(tot)}
          >
            {c.render({ ...tot, name: 'TOTAL' }, -1)}
          </td>
        ))}
      </tr>
    );
  };

  return (
    <div>
      <DataTable<FundGroup>
        columns={columns}
        rows={groups}
        rowKey={(g) => g.name}
        {...(onPick ? { onRowClick: (g: FundGroup) => onPick(g.name), rowTitle: 'Show this scheme' } : {})}
        footer={totalRow}
        thClassName={thClass}
        tdClassName={td}
        emptyMessage="Nothing to show."
      />
      <div className="px-3.5 py-2.5">
        <StageLegend />
      </div>
    </div>
  );
}

const PROJECT_COLUMNS: Array<DataColumn<FundRow>> = [
  { key: 'idx', label: '#', render: (_r, i) => i + 1, cellClassName: 'text-[#9CA3AF]' },
  {
    key: 'project',
    label: 'Project',
    minWidth: 220,
    render: ({ p }) => p.projectName,
    cellClassName: 'min-w-[220px] font-semibold',
    sortValue: ({ p }) => p.projectName,
    filter: { kind: 'text', value: ({ p }) => p.projectName },
  },
  {
    key: 'scheme',
    label: 'Scheme',
    render: ({ scheme }) => scheme,
    cellClassName: 'whitespace-nowrap text-[#374151]',
    sortValue: ({ scheme }) => scheme,
    filter: { kind: 'select', value: ({ scheme }) => scheme },
  },
  {
    key: 'agency',
    label: 'Sanctioning Agency',
    render: ({ p }) => (p.fundSanctionAgency ? String(p.fundSanctionAgency) : '—'),
    cellClassName: 'min-w-[130px] text-[11.5px] text-[#374151]',
    sortValue: ({ p }) => (p.fundSanctionAgency ? String(p.fundSanctionAgency) : null),
    filter: { kind: 'select', value: ({ p }) => (p.fundSanctionAgency ? String(p.fundSanctionAgency) : null), blankLabel: '—' },
  },
  amountColumn<FundRow>('sanctioned', 'Sanctioned', ({ f }) => f.sanctioned),
  amountColumn<FundRow>('relUDHD', 'Released to UDHD', ({ f }) => f.relUDHD, {
    cellClassName: 'whitespace-nowrap',
    render: ({ f }) => (
      <>
        {cr(f.relUDHD)}
        {f.relAssumed ? (
          <span title="Not entered — assumed equal to amount received by BUIDCo" className="text-[#B45309]">
            *
          </span>
        ) : null}
      </>
    ),
  }),
  amountColumn<FundRow>('received', 'Received by BUIDCo', ({ f }) => f.received),
  amountColumn<FundRow>('paid', 'Paid by BUIDCo', ({ f }) => f.paid),
  amountColumn<FundRow>('balance', 'Balance with BUIDCo', ({ f }) => f.balance, {
    cellClassName: 'font-bold',
    cellStyle: ({ f }) => ({ color: f.balance < -0.005 ? '#B91C1C' : FUND_COLORS.balance }),
  }),
  {
    key: 'where',
    label: 'Where is the money?',
    render: ({ f }) => <StageBar f={f} />,
    sortValue: ({ f }) => paidShareOf(f),
    filter: { kind: 'select', value: ({ f }) => dominantStageOf(f), options: MONEY_STAGE_OPTIONS, blankLabel: '—' },
  },
  {
    key: 'uc',
    label: 'UC to dept.',
    render: ({ p, f }) =>
      f.ucSent ? (
        <span className="text-[11.5px] font-semibold" style={{ color: f.ucStatus === 'Overdue' ? '#B91C1C' : '#15803D' }}>
          ✅ {fmtD(p.ucSubmissionDate)}
        </span>
      ) : f.paid > 0 || f.received > 0 ? (
        <span className="text-[11.5px] font-bold text-[#B91C1C]">❌ Not sent</span>
      ) : (
        <span className="text-[#9CA3AF]">—</span>
      ),
    cellClassName: 'whitespace-nowrap',
    // Sort by the UC date (latest first on the first click); no UC → last.
    sortValue: ({ p }) => ucDateOf(p),
    filter: { kind: 'select', value: ({ f }) => ucStateOf(f), options: UC_STATE_OPTIONS, blankLabel: '—' },
  },
];

export function ProjectFundTable({
  rows,
  onPick,
  selectedId,
}: {
  rows: readonly FundRow[];
  /** Row click → that project's fund position card. */
  onPick: (p: FundProject) => void;
  selectedId?: string | null;
}): JSX.Element {
  return (
    <DataTable<FundRow>
      columns={PROJECT_COLUMNS}
      rows={rows}
      rowKey={({ p }) => p.id}
      onRowClick={({ p }) => onPick(p)}
      rowTitle="Show this project's fund position"
      {...(selectedId !== undefined ? { selectedKey: selectedId } : {})}
      thClassName={thClass}
      tdClassName={td}
      emptyMessage="No projects match."
      noMatchMessage="No projects match the current column filters."
      testId="project-fund-table"
    />
  );
}
