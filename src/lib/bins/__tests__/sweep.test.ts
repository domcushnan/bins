import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/bins/db', () => ({ binsDb: {} }));

import { outcodeOf, randomPostcodeInCouncil, randomPostcodeInLad, reportToRow } from '@/lib/bins/health/sweep';
import { LAD_CENTRES } from '@/lib/bins/health/lad-centres';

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

  it('finds a random postcode inside the council from its area', async () => {
    const gss = 'E06000001';
    const near = vi.fn(async () =>
      new Response(JSON.stringify({ result: [
        { postcode: 'ZZ1 3ZZ', codes: { admin_district: 'E9' } },
        { postcode: 'ZZ1 4ZZ', codes: { admin_district: gss } },
      ] })),
    );
    expect(await randomPostcodeInLad(gss, near as unknown as typeof fetch, () => 0.5)).toBe('ZZ1 4ZZ');
    const url = String((near.mock.calls[0] as unknown[])[0]);
    expect(url).toMatch(/^https:\/\/api\.postcodes\.io\/postcodes\?lon=-?\d+\.\d+&lat=\d+\.\d+&radius=2000/);
  });

  it('gives up after a few points with nothing in the council, or with no known area', async () => {
    const empty = vi.fn(async () => new Response(JSON.stringify({ result: null })));
    expect(await randomPostcodeInLad('E06000001', empty as unknown as typeof fetch)).toBeNull();
    expect(empty).toHaveBeenCalledTimes(4);
    expect(await randomPostcodeInLad('X00000000', empty as unknown as typeof fetch)).toBeNull();
  });

  it('knows the area of every current council code', () => {
    expect(Object.keys(LAD_CENTRES).length).toBeGreaterThanOrEqual(361);
    for (const g of ['E08000038', 'E08000039', 'E06000066', 'S12000041', 'W06000023', 'N09000009']) {
      expect(LAD_CENTRES[g]).toBeDefined();
    }
  });
});
