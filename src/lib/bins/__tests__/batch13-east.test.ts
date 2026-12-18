// Synthetic tests for the Southend-on-Sea and North Warwickshire adapters.
// fetch is faked; nothing leaves the process. Postcodes, UPRNs and addresses
// are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseSouthendAddresses,
  parseSouthendCollections,
  southendOnSeaAdapter,
} from '../adapters/southend-on-sea';
import {
  northWarwickshireAdapter,
  parseNorthWarwickshireAddresses,
  parseNorthWarwickshireJobs,
} from '../adapters/north-warwickshire';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
    handler(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// ── Southend-on-Sea ─────────────────────────────────────────────────────────

const SE_ADDRESSES = {
  addresses: [
    { uprn: '900000001', fullAddress: '1 Example Road, Testtown', postcode: PC },
    { uprn: '900000002', addressLine1: '2 Example Road', addressLine2: '', town: 'Testtown', postcode: PC },
    { uprn: '900000001', fullAddress: '1 Example Road, Testtown', postcode: PC },
    { uprn: '', fullAddress: 'No UPRN' },
  ],
};

function seContainer(id: number, description: string, date: string, reason = '') {
  return {
    containerID: id,
    containerDescription: description,
    collectionDate: `${date}T00:00:00`,
    collectionWeek: null,
    dateChanged: Boolean(reason),
    dateChangeReason: reason,
  };
}

const SE_COLLECTIONS = {
  wasteCollectionDates: {
    uprn: '900000001',
    cacheKey: 'test',
    container1CollectionDetails: null,
    container2CollectionDetails: seContainer(2, 'Refuse Bin', '2027-01-02', 'Date changed due to holidays'),
    container5CollectionDetails: seContainer(5, 'Pink Lid Recycling Bin', '2026-12-24'),
    container6CollectionDetails: seContainer(6, 'Blue Lid Recycling Bin', '2027-01-02'),
    container9CollectionDetails: seContainer(9, 'Food Caddy', '2026-12-24'),
    container11CollectionDetails: seContainer(11, 'Garden Waste', '2026-12-10'),
  },
};

describe('southend-on-sea', () => {
  it('parses and dedupes addresses', () => {
    expect(parseSouthendAddresses(SE_ADDRESSES, PC)).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testtown', postcode: PC },
    ]);
    expect(parseSouthendAddresses({ addresses: [] }, PC)).toEqual([]);
    expect(() => parseSouthendAddresses({ error: 'x' }, PC)).toThrow();
  });

  it('parses containers, drops past dates and keeps the change note', () => {
    const out = parseSouthendCollections(SE_COLLECTIONS, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-24', 'recycling'],
      ['2026-12-24', 'food'],
      ['2027-01-02', 'general'],
      ['2027-01-02', 'recycling'],
    ]);
    expect(out[0].colour).toBe('pink');
    expect(out[3].colour).toBe('blue');
    expect(out[2].colour).toBe('unknown');
    expect(out.find(c => c.bin_type === 'general')?.notes).toMatch(/holidays/);
    expect(out.some(c => c.bin_type === 'garden')).toBe(false);
    expect(() => parseSouthendCollections({}, NOW)).toThrow();
    const same = structuredClone(SE_COLLECTIONS);
    same.wasteCollectionDates.container6CollectionDetails = seContainer(6, 'Blue Lid Recycling Bin', '2026-12-24');
    expect(parseSouthendCollections(same, NOW).filter(c => c.date === '2026-12-24')).toHaveLength(3);
  });

  it('runs the two lookups over HTTP', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fn = stubFetch(url => {
      if (url.includes('/webapi/addresses?postcode=ZZ1%201ZZ')) return json(SE_ADDRESSES);
      if (url.endsWith('/webapi/wastecollections/900000001')) return json(SE_COLLECTIONS);
      return new Response('nope', { status: 404 });
    });
    const addresses = await southendOnSeaAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    const collections = await southendOnSeaAdapter.getCollections(addresses[0]);
    expect(collections).toHaveLength(4);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('denied', { status: 403 }));
    await expect(southendOnSeaAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on a server error rather than returning []', async () => {
    stubFetch(() => new Response('oops', { status: 500 }));
    await expect(southendOnSeaAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });
});

// ── North Warwickshire ──────────────────────────────────────────────────────

function achieve(rows: unknown) {
  return { integration: { transformed: { rows_data: rows } } };
}

const NW_ADDRESSES = achieve({
  '900000011': { display: '11 Sample Lane, Testville', uprn: '900000011', postcode: PC },
  '900000012': { display: '12 Sample Lane, Testville', uprn: '900000012', postcode: PC },
});

const NW_JOBS: Record<string, unknown> = {
  '6964f19d080c5': achieve([{ ID: '1', JobName: ' Refuse 240L', Date: '06/01/2027' }]),
  '6964f19bc2e2e': achieve([
    { ID: '2', JobName: ' Recycling 240L', Date: '10/12/2026' },
    { ID: '3', JobName: ' Recycling 240L', Date: '23/12/2026' },
  ]),
  '6964f19aac313': achieve([{ ID: '4', JobName: ' Food Waste Caddy 23L', Date: '23/12/2026' }]),
  '695fc85344bb3': achieve([]),
};

function nwStub(onAddress?: () => Response) {
  return stubFetch((url, init) => {
    if (url.includes('/authapi/isauthenticated')) return json({ 'auth-session': 'fake-sid' });
    const id = new URL(url).searchParams.get('id') ?? '';
    const values = JSON.parse(String(init?.body ?? '{}')).formValues?.['Collection Details'] ?? {};
    if (id === '58bd4de0ac7b8') {
      if (onAddress) return onAddress();
      expect(values.postcode_search?.value).toBe(PC);
      return json(NW_ADDRESSES);
    }
    if (id === '695fc5d469d65') return json(achieve([{ AuthenticateResponse: 'fake-token' }]));
    if (id in NW_JOBS) {
      expect(values.AuthenticateResponse?.value).toBe('fake-token');
      expect(values.uprn?.value).toBe('900000011');
      expect(values.dateTodayFormatted?.value).toBe('2026-12-18');
      return json(NW_JOBS[id]);
    }
    return new Response('nope', { status: 404 });
  });
}

describe('north-warwickshire', () => {
  it('parses addresses from the apibroker rows', () => {
    expect(parseNorthWarwickshireAddresses(NW_ADDRESSES, PC)).toEqual([
      { uprn: '900000011', display: '11 Sample Lane, Testville', postcode: PC },
      { uprn: '900000012', display: '12 Sample Lane, Testville', postcode: PC },
    ]);
    expect(parseNorthWarwickshireAddresses(achieve([]), PC)).toEqual([]);
  });

  it('parses jobs, drops past dates and rejects unreadable dates', () => {
    const out = parseNorthWarwickshireJobs(NW_JOBS['6964f19bc2e2e'] as never, 'recycling', NOW);
    expect(out).toEqual([
      { bin_type: 'recycling', date: '2026-12-23', colour: 'unknown', frequency: 'unknown', notes: 'Recycling 240L' },
    ]);
    expect(() =>
      parseNorthWarwickshireJobs(achieve([{ JobName: 'Refuse', Date: 'soon' }]) as never, 'general', NOW),
    ).toThrow();
    const garden = parseNorthWarwickshireJobs(achieve([{ JobName: ' Green 240L', Date: '13/01/2027' }]) as never, 'garden', NOW);
    expect(garden[0].colour).toBe('green');
  });

  it('runs the address, token and service lookups', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    nwStub();
    const addresses = await northWarwickshireAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    const collections = await northWarwickshireAdapter.getCollections(addresses[0]);
    expect(collections.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-23', 'recycling'],
      ['2026-12-23', 'food'],
      ['2027-01-06', 'general'],
    ]);
  });

  it('rejects a 403 on the address lookup', async () => {
    nwStub(() => new Response('denied', { status: 403 }));
    await expect(northWarwickshireAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws when the address lookup reports an integration error', async () => {
    nwStub(() => json({ integration: { transformed: { error: 'boom' } } }));
    await expect(northWarwickshireAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});
