import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/bins/db', () => ({ binsDb: {} }));

import { outcodeOf, randomPostcodeInCouncil, reportToRow } from '@/lib/bins/health/sweep';

describe('postcode sweep helpers', () => {
  it('extracts outcodes', () => {
    expect(outcodeOf('zz1 1zz')).toBe('ZZ1');
    expect(outcodeOf('ZZ99ZZ')).toBe('ZZ9');
    expect(outcodeOf('not a postcode')).toBeNull();
  });

  it('maps probe outcomes to rows', () => {
    expect(
      reportToRow({ gss_code: 'E0', postcode: 'ZZ1 1ZZ', outcome: { kind: 'ok', addresses: 3, collections: 4, durationMs: 9 } }, 'probe'),
    ).toMatchObject({ outcome: 'ok', addresses: 3, collections: 4, duration_ms: 9, source: 'probe' });
    expect(
      reportToRow({ gss_code: 'E0', postcode: 'ZZ1 1ZZ', outcome: { kind: 'error', failedAt: 'lookup', error: 'boom', durationMs: 1 } }, 'random'),
    ).toMatchObject({ outcome: 'error', failed_at: 'lookup', error: 'boom', source: 'random' });
  });

  it('only accepts a random postcode in the same council', async () => {
    const reply = (gss: string) =>
      new Response(JSON.stringify({ result: { postcode: 'ZZ1 2ZZ', codes: { admin_district: gss } } }));
    const same = vi.fn(async () => reply('E0'));
    expect(await randomPostcodeInCouncil('ZZ1 1ZZ', 'E0', same as unknown as typeof fetch)).toBe('ZZ1 2ZZ');
    const other = vi.fn(async () => reply('E9'));
    expect(await randomPostcodeInCouncil('ZZ1 1ZZ', 'E0', other as unknown as typeof fetch)).toBeNull();
    expect(other).toHaveBeenCalledTimes(3);
  });
});
