// Synthetic tests for the batch 9 Midlands adapters: Hinckley and Bosworth,
// North West Leicestershire, Chesterfield and Rugby. fetch is faked; nothing
// leaves the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const undiciFetch = vi.hoisted(() => vi.fn());
vi.mock('undici', () => ({
  Agent: class {},
  fetch: undiciFetch,
}));

import {
  hinckleyBosworthAdapter,
  parseHinckleyAddresses,
  parseHinckleyIcs,
} from '../adapters/hinckley-bosworth';
import {
  northWestLeicestershireAdapter,
  parseNwlAddresses,
  parseNwlCollections,
} from '../adapters/north-west-leicestershire';
import {
  buildChesterfieldCollections,
  chesterfieldAdapter,
  parseAuraResponse,
  parseChesterfieldAddresses,
  resetChesterfieldConfigCache,
} from '../adapters/chesterfield';
import { parseRugbyAddresses, parseRugbyCollections, rugbyAdapter } from '../adapters/rugby';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

function textRes(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers });
}

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  undiciFetch.mockReset();
});

// ── Hinckley and Bosworth ────────────────────────────────────────────────────

const HB_SEARCH = `<html><form action="/address-search"><input name="fpcode"></form>
<ul id="selectaddress">
  <li><a href="/set-location?id=900000001&amp;redirect=refuse&amp;rememberloc="><strong>1 Example Road, Testtown, ${PC}</strong></a></li>
  <li><a href="/set-location?id=900000002&redirect=refuse&rememberloc="><strong>Flat A &amp; B, 2 Example Road, Testtown, ${PC}</strong></a></li>
  <li><a href="/set-location?id=900000001&redirect=refuse&rememberloc="><strong>1 Example Road, Testtown, ${PC}</strong></a></li>
</ul></html>`;

const HB_ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'DTSTART:20261216T070000',
  'SUMMARY:Black bin collection',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20261223T070000',
  'SUMMARY:Food waste bin collection',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20261223T070000',
  'SUMMARY:Blue lidded bin',
  '  collection',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261230',
  'SUMMARY:Black bin collection',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART:20270106T070000',
  'SUMMARY:Brown bin collection',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

describe('Hinckley and Bosworth', () => {
  it('reads address links, decoding entities and dropping duplicates', () => {
    const out = parseHinckleyAddresses(HB_SEARCH, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(out[1].display).toBe(`Flat A & B, 2 Example Road, Testtown, ${PC}`);
  });

  it('parses the calendar feed, unfolding lines and dropping past dates', () => {
    const out = parseHinckleyIcs(HB_ICS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'food', 'unknown'],
      ['2026-12-23', 'recycling', 'blue'],
      ['2026-12-30', 'general', 'black'],
      ['2027-01-06', 'garden', 'brown'],
    ]);
    expect(out[1].notes).toBe('Blue lidded bin');
  });

  it('returns [] for the empty feed of a property with no online schedule', () => {
    expect(parseHinckleyIcs('', NOW)).toEqual([]);
  });

  it('throws when the feed is not a calendar', () => {
    expect(() => parseHinckleyIcs('<html>error</html>', NOW)).toThrow(/not a calendar/);
  });

  it('looks up addresses and collections', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/address-search') ? textRes(HB_SEARCH) : textRes(HB_ICS, 200, { 'Content-Type': 'text/calendar' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const addrs = await hinckleyBosworthAdapter.lookupAddresses('zz1  1zz');
    expect(addrs).toHaveLength(2);
    expect(fetchMock.mock.calls[0][0]).toContain('fpcode=ZZ1%201ZZ');
    const cols = await hinckleyBosworthAdapter.getCollections(addrs[0]);
    expect(fetchMock.mock.calls[1][0]).toContain('/bin-collection-feed?round=900000001');
    expect(cols).toHaveLength(4);
  });

  it('returns [] for a search page with no addresses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textRes('<form action="/address-search"></form>')));
    await expect(hinckleyBosworthAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textRes('Forbidden', 403)));
    await expect(hinckleyBosworthAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws when the feed fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textRes('oops', 500)));
    await expect(
      hinckleyBosworthAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC }),
    ).rejects.toThrow(/HTTP 500/);
  });
});

// ── North West Leicestershire ────────────────────────────────────────────────

const NWL_SUGGESTIONS = [
  { label: '1, Example Road, Testtown, Leicestershire', value: 'nwl900000001' },
  { label: '2, Example Road, Testtown, Leicestershire', value: 'nwl900000002' },
  { label: 'Bad entry', value: 'other123' },
];

const NWL_HOME = `<html><p class="address">Your location is: <strong>1, Example Road</strong>.</p>
<div class="module refusecollectiondates"><div class="header"><h3 class="title">Refuse Collection Dates</h3></div>
<div class="body"><ul class="refuse">
<li class=" first"><strong class="date">Wed 16th Dec</strong><a class="refuse" href="#">Refuse</a></li>
<li><strong class="date">Tue 22nd Dec</strong><a class="refuse" href="#">Refuse</a></li>
<li><strong class="date">Tue 22nd Dec</strong><a class="recycling foodwaste" href="#">Food waste</a></li>
<li><strong class="date">Wed 6th Jan</strong><a class="gardenwaste" href="#">Garden Waste</a></li>
<li><strong class="date">Wed 6th Jan</strong><a class="recycling redbox" href="#">Red Box</a></li>
<li><strong class="date">Wed 6th Jan</strong><a class="recycling yellowbag" href="#">Yellow Bag</a></li>
</ul></div></div><ul class="other"><li><strong class="date">Mon 1st Feb</strong><a>Not a bin</a></li></ul></html>`;

describe('North West Leicestershire', () => {
  it('maps suggestions to numeric UPRNs', () => {
    const out = parseNwlAddresses(NWL_SUGGESTIONS, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(out[0].postcode).toBe(PC);
  });

  it('throws on a non-array address response', () => {
    expect(() => parseNwlAddresses({ error: 'x' }, PC)).toThrow(/unexpected/);
  });

  it('reads the collection module, merging same-day recycling containers', () => {
    const out = parseNwlCollections(NWL_HOME, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'general'],
      ['2026-12-22', 'food'],
      ['2027-01-06', 'garden'],
      ['2027-01-06', 'recycling'],
    ]);
    expect(out[3].notes).toBe('Red Box, Yellow Bag');
    expect(out[3].colour).toBe('mixed');
  });

  it('returns [] when the property is not on a waste route', () => {
    const html = '<div class="module refusecollectiondates"><p class="no-results">Not on a route</p></div>';
    expect(parseNwlCollections(html, NOW)).toEqual([]);
  });

  it('sets the location in a session and reads the home page', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('addresses.json')) return jsonRes(NWL_SUGGESTIONS);
      if (url.includes('/location?put=')) {
        return new Response(null, { status: 302, headers: { Location: '/', 'Set-Cookie': 'sess=abc; path=/' } });
      }
      const cookie = (init?.headers as Record<string, string>)?.Cookie;
      return textRes(cookie === 'sess=abc' ? NWL_HOME : '<html>no location</html>');
    });
    vi.stubGlobal('fetch', fetchMock);
    const addrs = await northWestLeicestershireAdapter.lookupAddresses(PC);
    expect(fetchMock.mock.calls[0][0]).toContain('term=ZZ1%201ZZ');
    const cols = await northWestLeicestershireAdapter.getCollections(addrs[0]);
    expect(fetchMock.mock.calls[1][0]).toContain('put=nwl900000001&rememberme=0');
    expect(cols).toHaveLength(4);
  });

  it('throws when the location is not applied', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/location?put=')
        ? new Response(null, { status: 302, headers: { 'Set-Cookie': 'sess=abc' } })
        : textRes('<html>home</html>'),
    ));
    await expect(
      northWestLeicestershireAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC }),
    ).rejects.toThrow(/not applied/);
  });

  it('rejects a 403 on the address lookup', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textRes('Forbidden', 403)));
    await expect(northWestLeicestershireAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Chesterfield ─────────────────────────────────────────────────────────────

const CH_APP = { auraConfig: { context: { fwuid: 'fw-test', loaded: { 'APPLICATION@markup://c:app': 'x1' } } } };

function auraOk(value: unknown): Response {
  return jsonRes({ actions: [{ id: '1;a', state: 'SUCCESS', returnValue: { returnValue: value, cacheable: false } }] });
}

const CH_ADDRESSES = JSON.stringify([
  { label: '1 Example Road, Testtown', value: '900000001' },
  { label: '2 Example Road, Testtown', value: '900000002' },
]);

const CH_SERVICES = {
  reducedServices: [
    {
      cbcFriendlyServiceName: 'General waste (household)',
      firstServiceTask: {
        id: 11,
        firstServiceTaskSchedule: { nextInstance: { currentScheduledDate: '2026-12-22T06:30:00.000Z' } },
      },
    },
    {
      cbcFriendlyServiceName: 'Recycling (household)',
      firstServiceTask: {
        id: 12,
        firstServiceTaskSchedule: { nextInstance: { currentScheduledDate: '2026-12-15T00:00:00.000Z' } },
      },
    },
  ],
};

const CH_FUTURE = {
  serviceTaskInstances: [
    { serviceTaskRef: { value: [11] }, instances: [
      { currentScheduledDate: '2027-01-05T00:00:00.000Z' },
      { currentScheduledDate: '2027-06-01T23:00:00.000Z' },
    ] },
    { serviceTaskRef: { value: [12] }, instances: [{ currentScheduledDate: '2026-12-29T00:00:00.000Z' }] },
  ],
};

function chesterfieldRouter(overrides: { addresses?: unknown; futureFails?: boolean } = {}) {
  return async (url: string, init?: { body?: string }) => {
    if (url.includes('.app?')) return jsonRes(CH_APP);
    const body = new URLSearchParams(init?.body ?? '');
    const msg = JSON.parse(body.get('message') ?? '{}');
    const ctx = JSON.parse(body.get('aura.context') ?? '{}');
    if (ctx.fwuid !== 'fw-test') return textRes('bad context', 500);
    const method = msg.actions[0].params.method;
    if (method === 'getAddressListFromPostCode') {
      return 'addresses' in overrides
        ? jsonRes({ actions: [{ state: 'SUCCESS', returnValue: overrides.addresses }] })
        : auraOk(CH_ADDRESSES);
    }
    if (method === 'getServicesByUPRN') return auraOk(CH_SERVICES);
    if (method === 'getFutureTasks') {
      return overrides.futureFails ? jsonRes({ actions: [{ state: 'ERROR' }] }) : auraOk(CH_FUTURE);
    }
    return textRes('unknown', 404);
  };
}

describe('Chesterfield', () => {
  beforeEach(() => resetChesterfieldConfigCache());

  it('unwraps Apex return values and treats a bare { cacheable } as null', () => {
    expect(parseAuraResponse(JSON.stringify({ actions: [{ state: 'SUCCESS', returnValue: { returnValue: 5 } }] }))).toBe(5);
    expect(parseAuraResponse(JSON.stringify({ actions: [{ state: 'SUCCESS', returnValue: { cacheable: false } }] }))).toBeNull();
    expect(() => parseAuraResponse(JSON.stringify({ actions: [{ state: 'ERROR' }] }))).toThrow(/Apex call failed/);
  });

  it('parses the address picklist string', () => {
    const out = parseChesterfieldAddresses(CH_ADDRESSES, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(parseChesterfieldAddresses(null, PC)).toEqual([]);
    expect(() => parseChesterfieldAddresses('{"x":1}', PC)).toThrow(/unexpected/);
  });

  it('combines next and future dates in London time, dropping past ones', () => {
    const out = buildChesterfieldCollections(CH_SERVICES.reducedServices, CH_FUTURE.serviceTaskInstances, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.notes])).toEqual([
      ['2026-12-22', 'general', 'General waste'],
      ['2026-12-29', 'recycling', 'Recycling'],
      ['2027-01-05', 'general', 'General waste'],
      ['2027-06-02', 'general', 'General waste'],
    ]);
  });

  it('runs the lookup through the Aura endpoint', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    undiciFetch.mockImplementation(chesterfieldRouter());
    const addrs = await chesterfieldAdapter.lookupAddresses(PC);
    expect(addrs).toHaveLength(2);
    const cols = await chesterfieldAdapter.getCollections(addrs[0]);
    expect(cols).toHaveLength(4);
  });

  it('keeps next dates when the future-task call fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    undiciFetch.mockImplementation(chesterfieldRouter({ futureFails: true }));
    const cols = await chesterfieldAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(cols.map(c => c.date)).toEqual(['2026-12-22']);
  });

  it('returns [] when no addresses match', async () => {
    undiciFetch.mockImplementation(chesterfieldRouter({ addresses: { cacheable: false } }));
    await expect(chesterfieldAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    undiciFetch.mockImplementation(async () => textRes('Forbidden', 403));
    await expect(chesterfieldAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Rugby ────────────────────────────────────────────────────────────────────

const RG_ADDRESSES = {
  addresses: [
    { uprn: '900000001', fullAddress: '1 Example Road, Testtown', postcode: PC },
    { uprn: '900000002', fullAddress: '2 Example Road, Testtown', postcode: PC },
  ],
};

const RG_COLLECTIONS = {
  wasteCollectionDates: {
    uprn: '900000001',
    cacheKey: 'x',
    container1CollectionDetails: {
      containerDescription: 'Black refuse bin', collectionDate: '2026-12-24T00:00:00', dateChanged: false,
    },
    container2CollectionDetails: {
      containerDescription: 'Blue-lid recycling bin', collectionDate: '2026-12-31T00:00:00',
      dateChanged: true, dateChangeReason: 'Christmas',
    },
    container3CollectionDetails: {
      containerDescription: 'Food caddy', collectionDate: '2026-12-11T00:00:00', dateChanged: false,
    },
    container4CollectionDetails: null,
  },
};

describe('Rugby', () => {
  it('maps addresses', () => {
    const out = parseRugbyAddresses(RG_ADDRESSES, PC);
    expect(out.map(a => [a.uprn, a.display])).toEqual([
      ['900000001', '1 Example Road, Testtown'],
      ['900000002', '2 Example Road, Testtown'],
    ]);
    expect(parseRugbyAddresses({ addresses: [] }, PC)).toEqual([]);
  });

  it('maps containers, notes date changes and drops past dates', () => {
    const out = parseRugbyCollections(RG_COLLECTIONS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'general', 'black'],
      ['2026-12-31', 'recycling', 'blue'],
    ]);
    expect(out[1].notes).toBe('Blue-lid recycling bin (changed: Christmas)');
  });

  it('runs the lookup against the JSON API', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/addresses?') ? jsonRes(RG_ADDRESSES) : jsonRes(RG_COLLECTIONS),
    );
    vi.stubGlobal('fetch', fetchMock);
    const addrs = await rugbyAdapter.lookupAddresses(PC);
    expect(fetchMock.mock.calls[0][0]).toContain('postcode=ZZ1%201ZZ');
    const cols = await rugbyAdapter.getCollections(addrs[0]);
    expect(fetchMock.mock.calls[1][0]).toContain('/wastecollections/900000001');
    expect(cols).toHaveLength(2);
  });

  it('rejects a 403 on the address lookup', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textRes('Forbidden', 403)));
    await expect(rugbyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on an unexpected collections response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ nope: true })));
    await expect(
      rugbyAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC }),
    ).rejects.toThrow(/unexpected/);
  });
});
