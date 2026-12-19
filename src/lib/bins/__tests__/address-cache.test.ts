import { beforeEach, describe, expect, it, vi } from 'vitest';

const state: { row: unknown; readError: { message: string } | null; upserts: unknown[] } = {
  row: null,
  readError: null,
  upserts: [],
};

vi.mock('@/lib/bins/db', () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: state.row, error: state.readError }),
    upsert: async (value: unknown) => {
      state.upserts.push(value);
      return { error: null };
    },
  };
  return { binsDb: { from: () => chain } };
});

import {
  ADDRESS_CACHE_TTL_MS,
  normalisePostcode,
  readCachedAddresses,
  writeCachedAddresses,
} from '@/lib/bins/address-cache';

const now = new Date('2026-12-17T12:00:00Z');
const addresses = [{ uprn: '1', display: '1 Test Street', postcode: 'ZZ1 1ZZ' }];

beforeEach(() => {
  state.row = null;
  state.readError = null;
  state.upserts = [];
});

describe('address cache', () => {
  it('normalises spacing and case', () => {
    expect(normalisePostcode('  zz1   1zz ')).toBe('ZZ1 1ZZ');
  });

  it('returns a fresh list for the same council', async () => {
    state.row = { gss_code: 'E0', addresses, expires_at: '2026-12-20T00:00:00Z' };
    expect(await readCachedAddresses('zz1 1zz', 'E0', now)).toEqual(addresses);
  });

  it('misses when expired, for another council, empty, or on error', async () => {
    state.row = { gss_code: 'E0', addresses, expires_at: '2026-12-17T11:00:00Z' };
    expect(await readCachedAddresses('ZZ1 1ZZ', 'E0', now)).toBeNull();
    state.row = { gss_code: 'E1', addresses, expires_at: '2026-12-20T00:00:00Z' };
    expect(await readCachedAddresses('ZZ1 1ZZ', 'E0', now)).toBeNull();
    state.row = { gss_code: 'E0', addresses: [], expires_at: '2026-12-20T00:00:00Z' };
    expect(await readCachedAddresses('ZZ1 1ZZ', 'E0', now)).toBeNull();
    state.row = null;
    state.readError = { message: 'relation does not exist' };
    expect(await readCachedAddresses('ZZ1 1ZZ', 'E0', now)).toBeNull();
  });

  it('writes a week-long entry and skips empty lists', async () => {
    await writeCachedAddresses('zz1 1zz', 'E0', [], now);
    expect(state.upserts).toHaveLength(0);
    await writeCachedAddresses('zz1 1zz', 'E0', addresses, now);
    expect(state.upserts).toEqual([
      {
        postcode: 'ZZ1 1ZZ',
        gss_code: 'E0',
        addresses,
        fetched_at: now.toISOString(),
        expires_at: new Date(now.getTime() + ADDRESS_CACHE_TTL_MS).toISOString(),
      },
    ]);
  });
});

it('refreshes ambiguous Rotherham lists from before the second address line was included',async()=>{
  state.row={gss_code:'E08000018',addresses:[addresses[0],{...addresses[0],uprn:'2'}],expires_at:new Date(+now+60000).toISOString()};
  expect(await readCachedAddresses('ZZ1 1ZZ','E08000018',now)).toBeNull();
});
