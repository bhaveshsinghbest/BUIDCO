import { ArrowLeft } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * The one Back button used everywhere (bhaveshTask.md): top-left of every
 * module page except Overview, and at the left of the header of the dashboard
 * panels and the project detail dialogs. `tone` picks the light version for
 * page backgrounds and the translucent one for the blue gradient headers,
 * matching the ✕ Close buttons already in those headers.
 */
interface Props {
  onClick: () => void;
  tone?: 'light' | 'dark';
  /** Tooltip saying where Back goes. */
  title?: string;
  className?: string;
  testId?: string;
}

export function BackButton({ onClick, tone = 'light', title, className, testId }: Props): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      data-testid={testId}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-[12px] font-semibold transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 active:translate-y-px',
        tone === 'dark'
          ? 'border-white/40 bg-white/15 text-white hover:bg-white/25 focus-visible:ring-white/70'
          : 'border-[#D1D5DB] bg-white text-[#1E3A5F] shadow-sm hover:bg-[#F3F4F6] focus-visible:ring-[#93C5FD]',
        className,
      )}
    >
      <ArrowLeft size={14} strokeWidth={2.5} aria-hidden />
      Back
    </button>
  );
}
