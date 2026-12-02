import { env } from '../../env';
import {
  HISTORY_LABEL,
  PRE_TENDER_STAGES,
  STAGE_INDEX,
  TENDER_ENTRY_SUBSTAGE,
  fmtDate,
  stageLabel,
} from '../../features/preTender/preTenderStages';
import type { PreTenderHistory, StageFields } from '../../types/preTender';
import './preTenderDashboard.css';

/**
 * The API returns same-origin "/api/pre-tender-files/…" links (signed, valid
 * 30 minutes). Resolved against VITE_API_BASE_URL so they also work when the
 * API is served from another origin; anything else is refused.
 */
export function documentHref(url: string): string | undefined {
  if (!/^\/api\/pre-tender-files\/\d+\?u=\d+&exp=\d+&sig=[A-Za-z0-9_-]+$/.test(url)) return undefined;
  const base = env.VITE_API_BASE_URL.replace(/\/+$/, '');
  return /^https?:\/\//i.test(base) ? `${base}${url.slice('/api'.length)}` : url;
}

function fieldText(fields: StageFields, key: keyof StageFields, type: string): string {
  const v = fields[key];
  if (v === null || v === undefined || v === '') return '—';
  if (type === 'date') return fmtDate(String(v));
  if (type === 'number') return `₹ ${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Cr`;
  return String(v);
}

/**
 * Stage History (bhaveshTask.md §11): six-stage vertical progression,
 * then the complete chronological history — transitions, actions, remarks,
 * responsible user, date and time. `showFields` adds every stage's recorded
 * values and the BOQ document (the read-only Pre-Tender History in the
 * Tender Dashboard's project details, §13).
 */
export function PreTenderHistoryContent({ data, showFields = false }: { data: PreTenderHistory; showFields?: boolean }): JSX.Element {
  const transferred = data.transferredAt !== null;
  const cur = transferred ? PRE_TENDER_STAGES.length : STAGE_INDEX[data.stage];
  const items = [...data.history].reverse();
  const boq = data.documents.filter((d) => d.isCurrent);

  return (
    <div>
      <p className="link as-text">{data.projectName}</p>
      {transferred ? (
        <p className="small" style={{ color: '#166534', margin: '0 0 8px' }}>
          ✓ Transferred to the Tender Dashboard ({TENDER_ENTRY_SUBSTAGE}) on {new Date(data.transferredAt!).toLocaleString('en-IN')} by{' '}
          <b>{data.transferredByLabel ?? '—'}</b>. This record is read-only.
        </p>
      ) : null}
      <ol className="ptd-mini">
        {PRE_TENDER_STAGES.map((s, i) => (
          <li key={s.key} className={i < cur ? 'done' : i === cur ? 'cur' : ''}>
            {i < cur ? '✓ ' : ''}
            {s.label}
          </li>
        ))}
        {transferred ? <li className="cur">Tender: {TENDER_ENTRY_SUBSTAGE}</li> : null}
      </ol>

      {showFields ? (
        <div style={{ marginBottom: 14 }}>
          {PRE_TENDER_STAGES.map((s) => (
            <section key={s.key} className="ptd-histstage">
              <h4>{s.label}</h4>
              <dl className="ptd-fieldgrid">
                {s.fields.map((f) => (
                  <div key={f.key}>
                    <dt>{f.label}</dt>
                    <dd>{fieldText(data.fields, f.key, f.type)}</dd>
                  </div>
                ))}
                {s.requiresBoqDocument ? (
                  <div>
                    <dt>BOQ Document</dt>
                    <dd>
                      {boq.length === 0
                        ? '—'
                        : boq.map((d) => (
                            <a key={d.documentId} className="link" href={documentHref(d.url)} target="_blank" rel="noopener noreferrer">
                              {d.fileName} (v{d.version})
                            </a>
                          ))}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>
          ))}
        </div>
      ) : null}

      {items.length === 0 ? (
        <p className="muted">No history yet.</p>
      ) : (
        <ol className="ptd-timeline">
          {items.map((h) => (
            <li key={h.historyId}>
              <div className="t-head">
                <b>{HISTORY_LABEL[h.action] ?? h.action}</b>
                <span className="muted small">{new Date(h.performedAt).toLocaleString('en-IN')}</span>
              </div>
              {(h.fromStage || h.toStage) && h.fromStage !== h.toStage ? (
                <div>
                  {h.fromStage ? stageLabel(h.fromStage) : ''}
                  {h.fromStage && h.toStage ? ' → ' : ''}
                  {h.toStage ? stageLabel(h.toStage) : ''}
                </div>
              ) : null}
              {h.detail ? <div className="muted small">{h.detail}</div> : null}
              {h.remarks ? <div className="t-rem">“{h.remarks}”</div> : null}
              <div className="muted small">
                by {h.performedByLabel}
                {h.performedByRole ? ` (${h.performedByRole})` : ''}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
