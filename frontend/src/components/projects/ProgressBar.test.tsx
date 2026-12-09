/**
 * QA-38 — a progress bar must carry an accessible name (WCAG 4.1.2); axe
 * reported 200 unnamed progressbars on the Projects page.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProgressBar } from './ProgressBar';

describe('ProgressBar', () => {
  it('is a named progressbar with the clamped value', () => {
    render(<ProgressBar value={140} />);
    const bar = screen.getByRole('progressbar', { name: 'Progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe('100');
  });

  it('uses the caller\'s label when one is given', () => {
    render(<ProgressBar value={42.4} label="Physical progress" />);
    expect(screen.getByRole('progressbar', { name: 'Physical progress' }).getAttribute('aria-valuenow')).toBe('42');
  });

  it('still renders the visible percentage', () => {
    render(<ProgressBar value={42.4} />);
    expect(screen.getByText('42.4%')).toBeTruthy();
  });
});
