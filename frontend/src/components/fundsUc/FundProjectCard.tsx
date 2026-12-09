/**
 * A project's fund position at a glance (bhaveshTask.md §13): opened by
 * clicking a project row in any Funds table, closed with ✕, Close, Esc or
 * a click outside. From here the full flow diagram (the Project-wise view)
 * and the project profile are one click away.
 */
import { useEffect, useRef } from 'react';
import { cr, fmtD, FUND_COLORS, sharePercentsOf, type FundRow } from '../../lib/fundsUc';
import type { FundingSource } from '../../types/api';
import { BackButton } from '../ui/BackButton';
import { StageBar, StageLegend, UcStatusPill } from './fundsUi';

function Figure({ label, value, color, note }: { label: string; value: number; color?: string; note?: string | undefined }): JSX.Element {
  return (
    <div className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-[0.04em] text-[#6B7280]">{label}</div>
      <div className="text-[16px] font-extrabold tabular-nums" style={color ? { color } : undefined}>
        {cr(value)} <span className="text-[10.5px] font-semibold">Cr.</span>
      </div>
      {note ? <div className="text-[10px] text-[#B45309]">{note}</div> : null}
    </div>
  );
}

export function FundProjectCard({
  row,
  onClose,
  onShowFlow,
  onOpenProfile,
}: {
  row: FundRow;
  onClose: () => void;
  /** Opens the project in Project-wise (flow diagram + UC detail). */
  onShowFlow?: (() => void) | undefined;
  onOpenProfile?: (() => void) | undefined;
}): JSX.Element {
  const { p, f, scheme } = row;
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Focus moves into the card and returns to the clicked row afterwards;
  // Esc closes it from anywhere.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, []);

  const fundingSource = p.fundingSourceType ? (String(p.fundingSourceType) as FundingSource) : null;
  const shares = fundingSource
    ? sharePercentsOf({ fundingSource, centralSharePct: p.centralSharePct ?? null, stateSharePct: p.stateSharePct ?? null })
    : null;
  const label = 'text-[10.5px] font-bold uppercase text-[#6B7280]';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-labelledby="fund-project-card-title">
      <button type="button" aria-label="Close" tabIndex={-1} className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <section
        className="relative flex max-h-[92vh] w-full max-w-[720px] flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-2xl"
        data-testid="fund-project-card"
      >
        <header
          className="flex items-start justify-between gap-3 px-4 py-3 text-white sm:px-5"
          style={{ background: 'linear-gradient(100deg, #1E3A5F 0%, #2563EB 100%)' }}
        >
          <div className="flex min-w-0 items-start gap-3">
            {/* Back (bhaveshTask.md) — to the Funds table the card was opened from. */}
            <BackButton tone="dark" onClick={onClose} title="Back to the Funds tracker" testId="fund-card-back" />
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#93C5FD]">Fund position</p>
              <h3 id="fund-project-card-title" className="text-[15px] font-extrabold leading-snug">
                {p.projectName}
              </h3>
              <p className="text-[11.5px] text-[#DBEAFE]">
                {scheme}
                {p.fundSanctionAgency ? ` · ${String(p.fundSanctionAgency)}` : ''}
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-md border border-white/70 px-3 py-1 text-[12px] font-semibold hover:bg-white/10"
          >
            ✕ Close
          </button>
        </header>

        <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Figure label="Sanctioned" value={f.sanctioned} color={FUND_COLORS.sanction} note={f.sanctionedAssumed ? 'From the AA amount' : undefined} />
            <Figure label="Released to UDHD" value={f.relUDHD} color={FUND_COLORS.udhd} note={f.relAssumed ? 'Assumed = received' : undefined} />
            <Figure label="Received by BUIDCo" value={f.received} color={FUND_COLORS.buidco} />
            <Figure label="Opening balance" value={f.opening} color={FUND_COLORS.opening} />
            <Figure label="Paid by BUIDCo" value={f.paid} color={FUND_COLORS.paid} />
            <Figure label="Available with BUIDCo" value={f.balance} color={f.balance < -0.005 ? '#B91C1C' : FUND_COLORS.balance} />
            <Figure label="Lying with UDHD" value={f.withUDHD} color={FUND_COLORS.lyingUDHD} />
            <Figure label="Yet to be released" value={f.yetToRelease} color={FUND_COLORS.yet} />
          </div>

          <div>
            <div className="mb-1.5 text-[11.5px] font-bold text-[#374151]">Where is the money?</div>
            <StageBar f={f} height={14} minWidth={0} />
            <div className="mt-1.5">
              <StageLegend />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-[12.5px] sm:grid-cols-4">
            <div>
              <div className={label}>UC sent?</div>
              <div className="font-extrabold" style={{ color: f.ucSent ? '#15803D' : '#B91C1C' }}>
                {f.ucSent ? `✅ ${fmtD(p.ucSubmissionDate)}` : '❌ Not sent'}
              </div>
              {p.ucSentTo ? <div className="text-[11px] text-[#6B7280]">{String(p.ucSentTo)}</div> : null}
            </div>
            <div>
              <div className={label}>UC status</div>
              <UcStatusPill status={f.ucStatus} />
            </div>
            <div>
              <div className={label}>Covered by UC</div>
              <div className="font-extrabold tabular-nums">{cr(Math.min(f.ucCertified, f.paid))} Cr.</div>
            </div>
            <div>
              <div className={label}>Spent, not covered</div>
              <div className="font-extrabold tabular-nums" style={{ color: f.ucUncovered > 0.005 ? '#B91C1C' : '#15803D' }}>
                {cr(f.ucUncovered)} Cr.
              </div>
            </div>
            {fundingSource ? (
              <div className="col-span-full text-[12px] text-[#4B5563]">
                Funding source: <b>{fundingSource}</b>
                {shares && shares.centralPct !== null && shares.statePct !== null ? ` · Central ${shares.centralPct}% / State ${shares.statePct}%` : ''}
              </div>
            ) : null}
            {p.ucSanctionNo || p.ucSanctionDate ? (
              <div className="col-span-full text-[12px] text-[#4B5563]">
                Sanction ref: <b>{p.ucSanctionNo ? String(p.ucSanctionNo) : '—'}</b> dated {fmtD(p.ucSanctionDate)}
              </div>
            ) : null}
          </div>
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t border-[#F3F4F6] px-4 py-3 sm:px-5">
          {onShowFlow ? (
            <button
              type="button"
              onClick={onShowFlow}
              className="rounded-[7px] border border-[#2563EB] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF]"
            >
              View flow diagram
            </button>
          ) : null}
          {onOpenProfile ? (
            <button
              type="button"
              onClick={onOpenProfile}
              className="rounded-[7px] border border-[#2563EB] bg-[#2563EB] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8]"
            >
              Open project profile →
            </button>
          ) : null}
          <button type="button" onClick={onClose} className="rounded-[7px] border border-[#D1D5DB] bg-white px-3.5 py-1.5 text-[12px] hover:bg-[#F9FAFB]">
            Close
          </button>
        </footer>
      </section>
    </div>
  );
}
