import { describe, expect, it } from 'vitest';
import { sweepAllowed, WRITES_ON_LOOKUP, WRITE_ON_LOOKUP_MIN_INTERVAL_MS } from '@/lib/bins/health/write-on-lookup';

describe('sweep limits for councils whose lookup writes a record', () => {
  const now = Date.UTC(2026, 11, 18, 12);

  it('lists the councils whose lookup writes a record', () => {
    expect(Object.keys(WRITES_ON_LOOKUP).sort()).toEqual(['E06000027', 'E07000035', 'E07000078', 'E07000079', 'E07000080', 'E07000099', 'E07000107', 'E07000141', 'E07000172', 'E07000173', 'E07000176', 'E07000181']);
  });

  it('lets other councils be swept every run', () => {
    expect(sweepAllowed('E99999999', now - 60_000, now)).toBe(true);
    expect(sweepAllowed('E99999999', undefined, now)).toBe(true);
  });

  it('sweeps a writing council at most once a day', () => {
    expect(sweepAllowed('E07000099', undefined, now)).toBe(true);
    expect(sweepAllowed('E07000099', now - 15 * 60_000, now)).toBe(false);
    expect(sweepAllowed('E07000099', now - WRITE_ON_LOOKUP_MIN_INTERVAL_MS + 1, now)).toBe(false);
    expect(sweepAllowed('E07000099', now - WRITE_ON_LOOKUP_MIN_INTERVAL_MS, now)).toBe(true);
  });
});
