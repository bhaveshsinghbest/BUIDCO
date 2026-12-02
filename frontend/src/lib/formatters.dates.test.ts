import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

describe('calendar dates west of Greenwich (QA-15)', () => {
  const original = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/Los_Angeles';
    vi.resetModules();
  });
  afterAll(() => {
    process.env.TZ = original;
  });

  it('shows the stored day, not the day before', async () => {
    const { formatDate } = await import('./formatters');
    expect(formatDate('2026-01-01')).toBe('01 Jan 2026');
    expect(formatDate('2026-05-15')).toBe('15 May 2026');
  });

  it('treats an impossible date as unknown and leaves timestamps alone', async () => {
    const { formatDate } = await import('./formatters');
    expect(formatDate('2026-02-31')).toBe('—');
    expect(formatDate('2026-01-01T02:00:00Z')).toBe('31 Dec 2025');
  });
});
