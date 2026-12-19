// Synthetic regression tests for /api/bins/schedule: stale holiday changes,
// empty schedules and council failures. The database, adapter registry and
// health recorder are mocked; made-up UPRNs only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { BinCacheRow, BinCollection } from '../types';

let councilReads=0;
const state: {
  cache: BinCacheRow | null;
  upserts: BinCacheRow[];
  collections: () => Promise<BinCollection[]>;
} = { cache: null, upserts: [], collections: async () => [] };

vi.mock('@/lib/bins/db', () => {
  const council = { gss_code: 'X00000001', name: 'Testshire Council', active: true };
  const query = (table: string) => {
    if(table==='bin_councils')councilReads++;
    const q = {
      select: () => q,
      eq: () => q,
      gt: () => q,
      maybeSingle: async () => ({
        data: table === 'bin_cache' ? state.cache : council,
        error: null,
      }),
      upsert: async (row: BinCacheRow) => {
        state.upserts.push(row);
        state.cache = row;
        return { error: null };
      },
    };
    return q;
  };
  return { binsDb: { from: query } };
});

vi.mock('@/lib/bins/registry', () => ({
  getAdapter: () => ({ getCollections: () => state.collections(), lookupAddresses: async () => [] }),
}));

vi.mock('@/lib/bins/adapter-health', () => ({
  recordAdapterFailure: vi.fn(async () => undefined),
  recordAdapterSuccess: vi.fn(async () => undefined),
}));

const { POST } = await import('@/app/api/bins/schedule/route');

const bin = (date: string): BinCollection => ({ bin_type: 'general', date, colour: 'black', frequency: 'weekly' });

function call() {
  return POST(
    new NextRequest('http://localhost/api/bins/schedule', {
      method: 'POST',
      body: JSON.stringify({ gss_code: 'X00000001', uprn: '000000000001', postcode: 'ZZ1 1ZZ', address: '1 Test Street' }),
    }),
  );
}

beforeEach(() => {
  state.cache = null;
  state.upserts = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('stale holiday change', () => {
  it('picks up a revised Christmas date within a day, not seven', async () => {
    // Day 0: council says 25 December.
    vi.setSystemTime(new Date('2026-12-18T09:00:00Z'));
    state.collections = async () => [bin('2026-12-25')];
    let body = await (await call()).json();
    expect(body.collections[0].date).toBe('2026-12-25');
    // Holiday season: cached for one day, not seven.
    expect(Date.parse(body.expires_at) - Date.parse(body.cached_at)).toBe(86_400_000);

    // Council publishes the change to 28 December.
    state.collections = async () => [bin('2026-12-28')];

    // Same day: cache still served, labelled with when it was checked.
    vi.setSystemTime(new Date('2026-12-18T18:00:00Z'));
    body = await (await call()).json();
    expect(body.collections[0].date).toBe('2026-12-25');
    expect(body.cached_at).toBe('2026-12-18T09:00:00.000Z');

    // Day 1: refetched, revised date served with a new checked time.
    vi.setSystemTime(new Date('2026-12-19T09:30:00Z'));
    body = await (await call()).json();
    expect(body.collections[0].date).toBe('2026-12-28');
    expect(body.cached_at).toBe('2026-12-19T09:30:00.000Z');
    expect(body.stale).toBeUndefined();
  });

  it('does not keep serving an old seven-day row in December', async () => {
    vi.setSystemTime(new Date('2026-12-22T09:00:00Z'));
    state.cache = {
      gss_code: 'X00000001', uprn: '000000000001', postcode: 'ZZ1 1ZZ', address: '1 Test Street',
      schedule: [bin('2026-12-25')],
      cached_at: '2026-12-20T09:00:00Z',
      expires_at: '2026-12-27T09:00:00Z', // written under the old flat 7-day rule
    };
    state.collections = async () => [bin('2026-12-28')];
    const body = await (await call()).json();
    expect(body.collections[0].date).toBe('2026-12-28');
  });

  it('keeps seven days for a distant collection outside the season', async () => {
    vi.setSystemTime(new Date('2026-10-01T09:00:00Z'));
    state.collections = async () => [bin('2026-10-08')];
    const body = await (await call()).json();
    expect(Date.parse(body.expires_at) - Date.parse(body.cached_at)).toBe(7 * 86_400_000);
  });
});

describe('empty schedules', () => {
  it('does not cache an empty result, says so with a code, then caches a later real result', async () => {
    vi.setSystemTime(new Date('2026-10-01T09:00:00Z'));
    state.collections = async () => [];
    const res = await call();
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'empty_schedule' });
    expect(state.upserts).toHaveLength(0);

    state.collections = async () => [bin('2026-10-08')];
    const ok = await (await call()).json();
    expect(ok.collections).toHaveLength(1);
    expect(state.upserts).toHaveLength(1);
  });
});

describe('council failure after the cache has expired', () => {
  it('serves a recent cached copy marked stale', async () => {
    vi.setSystemTime(new Date('2026-10-10T09:00:00Z'));
    state.cache = {
      gss_code: 'X00000001', uprn: '000000000001', postcode: 'ZZ1 1ZZ', address: '1 Test Street',
      schedule: [bin('2026-10-15')],
      cached_at: '2026-10-01T09:00:00Z',
      expires_at: '2026-10-08T09:00:00Z',
    };
    state.collections = async () => { throw new Error('council timeout'); };
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.stale).toBe(true);
    expect(body.cached_at).toBe('2026-10-01T09:00:00Z');
  });

  it('returns a clear failure, not a blank schedule, when no usable copy exists', async () => {
    vi.setSystemTime(new Date('2026-10-30T09:00:00Z'));
    state.cache = {
      gss_code: 'X00000001', uprn: '000000000001', postcode: 'ZZ1 1ZZ', address: '1 Test Street',
      schedule: [bin('2026-11-05')],
      cached_at: '2026-10-01T09:00:00Z', // too old for a fallback
      expires_at: '2026-10-08T09:00:00Z',
    };
    state.collections = async () => { throw new Error('council timeout'); };
    const res = await call();
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ code: 'adapter_failed' });
  });
});

describe('input bounds', () => {
  const post = (body: Record<string, string>) =>
    POST(new NextRequest('http://localhost/api/bins/schedule', { method: 'POST', body: JSON.stringify(body) }));
  const ok = { gss_code: 'X00000001', uprn: '000000000001', postcode: 'ZZ1 1ZZ', address: '1 Test Street' };

  it('refuses malformed council codes and oversized fields before any lookup', async () => {
    state.collections = async () => { throw new Error('adapter must not be called'); };
    for (const bad of [
      { ...ok, gss_code: 'not-a-code' },
      { ...ok, gss_code: 'X0000000' },
      { ...ok, uprn: '1'.repeat(101) },
      { ...ok, postcode: 'ZZ1 1ZZ ZZ1 1ZZ' },
      { ...ok, address: 'a'.repeat(301) },
    ]) {
      const res = await post(bad);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('invalid_request');
    }
    expect(state.upserts).toHaveLength(0);
  });

  it('still accepts a synthetic non-numeric UPRN', async () => {
    vi.setSystemTime(new Date('2027-03-01T09:00:00Z'));
    state.collections = async () => [bin('2027-03-04')];
    const res = await post({ ...ok, uprn: 'ZZ1_1ZZ_general' });
    expect(res.status).toBe(200);
  });
});

it('reads the directory once on a cache miss',async()=>{
  councilReads=0;
  vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
  state.collections=async()=>[bin('2026-12-24')];
  const result=await call();
  expect(result.status).toBe(200);
  expect((await result.json()).council).toBe('Testshire Council');
  expect(councilReads).toBe(1);
});
