import { useEffect, useRef, useState } from 'react';
import type { ProjectListItem } from '../../types/api';
import { Button } from '../ui/button';

export type TenderArchiveAction = 'archive' | 'retender';

/** Must match the backend's tenderArchiveSchema (remarks max 1000; re-tender needs ≥ 3). */
const REMARKS_MAX = 1000;
const RETENDER_MIN = 3;
const NAMES_SHOWN = 5;

const COPY: Record<
  TenderArchiveAction,
  { eyebrow: string; title: (n: number) => string; body: string; confirm: string; busy: string }
> = {
  archive: {
    eyebrow: 'Archive — Work Order Issued',
    title: (n) => `Archive ${n === 1 ? 'this project' : `these ${n} projects`}?`,
    body:
      'The tender is complete. Archiving moves the project out of the active Project Stages and the pending counts into the Archived tab.',
    confirm: 'Archive',
    busy: 'Archiving…',
  },
  retender: {
    eyebrow: 'Re-tender',
    title: (n) => `Re-tender ${n === 1 ? 'this project' : `these ${n} projects`}?`,
    body:
      'The current tender will be closed and the project moved to the Archived tab, marked as Re-tendered. It leaves the active Project Stages and the pending counts.',
    confirm: 'Re-tender',
    busy: 'Re-tendering…',
  },
};

/**
 * Confirmation gate for Archive and Re-tender (bhaveshTask.md "Add
 * confirmation dialogs before Archive and Re-tender operations").
 *
 * Neither action can be undone from the dashboard, so: Cancel takes the
 * initial focus, Escape and the backdrop cancel, and the confirm button is
 * disabled while the request is in flight so a double click cannot send it
 * twice (the server also ignores an already-archived project).
 *
 * A reason is required for Re-tender and optional for Archive; it is saved
 * with the archive record and in the audit trail.
 */
export function TenderArchiveDialog({
  action,
  projects,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  action: TenderArchiveAction;
  projects: ProjectListItem[];
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (remarks: string) => void;
}): JSX.Element {
  const copy = COPY[action];
  const [remarks, setRemarks] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  const trimmed = remarks.trim();
  const reasonRequired = action === 'retender';
  const reasonOk = !reasonRequired || trimmed.length >= RETENDER_MIN;

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  const shown = projects.slice(0, NAMES_SHOWN);
  const more = projects.length - shown.length;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center px-3"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="tender-archive-title"
      aria-describedby="tender-archive-body"
    >
      <button
        type="button"
        aria-label="Close"
        className="fixed inset-0 bg-black/60 backdrop-blur-sm"
        onClick={busy ? undefined : onCancel}
      />
      <div className="relative flex max-h-[calc(100vh-24px)] w-full max-w-md flex-col rounded-xl border border-[#E5E7EB] bg-white shadow-2xl">
        <header className="border-b border-[#F3F4F6] px-4 py-3.5 sm:px-5 sm:py-4">
          <p
            className={
              action === 'retender'
                ? 'text-[10.5px] font-bold uppercase tracking-wider text-[#B45309]'
                : 'text-[10.5px] font-bold uppercase tracking-wider text-[#15803D]'
            }
          >
            {copy.eyebrow}
          </p>
          <h3 id="tender-archive-title" className="mt-1 text-[16px] font-bold text-[#111827]">
            {copy.title(projects.length)}
          </h3>
        </header>

        <div className="space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
          <p id="tender-archive-body" className="text-[13px] leading-relaxed text-[#374151]">
            {copy.body} Nothing is deleted: tender details, financials, documents, remarks and stage
            history are kept and stay viewable for at least 2 years.
          </p>

          <ul className="space-y-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-[12.5px] text-[#111827]">
            {shown.map((p) => (
              <li key={p.projectId} className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-semibold">{p.projectName}</span>
                <span className="text-[11px] text-[#6B7280]">{p.tenderSubStage ?? '—'}</span>
              </li>
            ))}
            {more > 0 ? (
              <li className="text-[11.5px] text-[#6B7280]">and {more} more…</li>
            ) : null}
          </ul>

          <label className="grid gap-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
              Reason {reasonRequired ? <span className="text-[#B91C1C]">*</span> : '(optional)'}
            </span>
            <textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value.slice(0, REMARKS_MAX))}
              rows={3}
              disabled={busy}
              placeholder={
                reasonRequired
                  ? 'e.g. Single bid received; tender to be re-invited'
                  : 'e.g. Work order issued; handed over to execution'
              }
              aria-required={reasonRequired}
              className="w-full resize-y rounded border border-[#D1D5DB] bg-white px-2 py-1.5 text-[12.5px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1E3A5F] disabled:bg-[#F9FAFB]"
            />
            <span className="flex justify-between text-[10.5px] text-[#6B7280]">
              <span>
                {reasonRequired && !reasonOk ? `At least ${RETENDER_MIN} characters.` : 'Saved with the record and the audit trail.'}
              </span>
              <span className="tabular-nums">
                {remarks.length}/{REMARKS_MAX}
              </span>
            </span>
          </label>

          {error ? (
            <p className="rounded border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#B91C1C]" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[#F3F4F6] px-4 py-3 sm:px-5">
          <Button ref={cancelRef} variant="outline" size="sm" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={action === 'retender' ? 'destructive' : 'default'}
            size="sm"
            onClick={() => onConfirm(trimmed)}
            disabled={busy || !reasonOk}
          >
            {busy ? copy.busy : copy.confirm}
          </Button>
        </footer>
      </div>
    </div>
  );
}
