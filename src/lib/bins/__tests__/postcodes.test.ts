import { describe, expect, it } from 'vitest';
import { lookupPostcode } from '../postcodes';
import { friendlyError } from '../client';

// Synthetic postcode only; no network calls.
const PC = 'ZZ1 1ZZ';
const json = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('lookupPostcode', () => {
  it('returns the council for a known postcode', async () => {
    const r = await lookupPostcode(PC, json(200, {
      status: 200,
      result: { postcode: PC, admin_district: 'Test Council', codes: { admin_district: 'E00000001' } },
    }));
    expect(r).toEqual({ status: 'found', match: { gss_code: 'E00000001', council_name: 'Test Council', postcode: PC } });
  });

  it('says not found only when postcodes.io says so', async () => {
    expect(await lookupPostcode(PC, json(404, { status: 404, error: 'Postcode not found' })))
      .toEqual({ status: 'not_found' });
  });

  it('treats outages, timeouts and bad bodies as unavailable, not a wrong postcode', async () => {
    expect(await lookupPostcode(PC, json(503, {}))).toEqual({ status: 'unavailable' });
    expect(await lookupPostcode(PC, json(429, {}))).toEqual({ status: 'unavailable' });
    const throws = (async () => { throw new Error('network'); }) as unknown as typeof fetch;
    expect(await lookupPostcode(PC, throws)).toEqual({ status: 'unavailable' });
    const notJson = (async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch;
    expect(await lookupPostcode(PC, notJson)).toEqual({ status: 'unavailable' });
  });

  it('has a friendly message for the unavailable case', () => {
    expect(friendlyError('postcode_lookup_unavailable').title).toMatch(/couldn’t check/);
  });
});
