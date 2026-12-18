// Synthetic tests for the batch 11 Midlands adapters: Oadby and Wigston and
// Cannock Chase. fetch is faked; nothing leaves the process. Postcodes, UPRNs
// and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  oadbyAndWigstonAdapter,
  parseOadbyWigstonAddresses,
  parseOadbyWigstonCollections,
} from '../adapters/oadby-and-wigston';
import {
  cannockChaseAdapter,
  parseCannockChaseAddresses,
  parseCannockChaseCollections,
} from '../adapters/cannock-chase';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z'); // a Thursday

function fakeNow() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── Oadby and Wigston ────────────────────────────────────────────────────────

const OW_SUGGESTIONS = [
  { label: '1, Example Road, Exampletown, Leicestershire', value: 'ow100000000001' },
  { label: '2, Example Road, Exampletown, Leicestershire', value: 'ow100000000002' },
  { label: 'Example Road', value: 'street:123' },
];

const OW_HOME =
  '<p class="address">Your location is: <strong>1, Example Road</strong>.</p>' +
  '<div class="module refusecollectiondates"><div class="body"><ul class="refuse">' +
  '<li class=" first"><strong class="date">Today</strong><a class="recycling" href="#">Recycling</a></li>' +
  '<li><strong class="date">Today</strong><a class="recycling foodwaste" href="#">Food waste</a></li>' +
  '<li><strong class="date">Wednesday 23 Dec</strong><a class="refuse" href="#">Refuse</a></li>' +
  '<li><strong class="date">Friday 8 Jan</strong><a class="garden" href="#">Garden waste</a></li>' +
  '</ul></div></div>';

describe('Oadby and Wigston', () => {
  it('keeps property suggestions only', () => {
    const out = parseOadbyWigstonAddresses(OW_SUGGESTIONS, PC);
    expect(out.map(a => a.uprn)).toEqual(['100000000001', '100000000002']);
    expect(out[0]).toEqual({ uprn: '100000000001', display: '1, Example Road, Exampletown, Leicestershire', postcode: PC });
  });

  it('reads the collection list, treating "Today" as London today and inferring the year', () => {
    const out = parseOadbyWigstonCollections(OW_HOME, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-17', 'recycling'],
      ['2026-12-17', 'food'],
      ['2026-12-23', 'general'],
      ['2027-01-08', 'garden'],
    ]);
  });

  it('throws when the page shows no chosen location', () => {
    expect(() => parseOadbyWigstonCollections('<html>Find your property</html>', NOW)).toThrow(/location/);
  });

  it('sets the location cookie, then reads the home page with it', async () => {
    fakeNow();
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/data/ac/addresses.json')) {
        expect(new URL(url).searchParams.get('term')).toBe(PC);
        return new Response(JSON.stringify(OW_SUGGESTIONS), { status: 200 });
      }
      if (url.includes('/location?')) {
        expect(new URL(url).searchParams.get('put')).toBe('ow100000000002');
        expect(init?.redirect).toBe('manual');
        return new Response(null, {
          status: 302,
          headers: { location: 'https://my.oadby-wigston.gov.uk', 'set-cookie': 'my_location=abc; path=/' },
        });
      }
      const cookie = (init?.headers as Record<string, string>).Cookie;
      expect(cookie).toContain('my_location=abc');
      return new Response(OW_HOME, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const addresses = await oadbyAndWigstonAdapter.lookupAddresses('zz11zz');
    expect(addresses).toHaveLength(2);
    const out = await oadbyAndWigstonAdapter.getCollections(addresses[1]);
    expect(out).toHaveLength(4);
  });

  it('returns [] for an empty suggestion list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
    await expect(oadbyAndWigstonAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects when the address lookup answers 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
    await expect(oadbyAndWigstonAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Cannock Chase ────────────────────────────────────────────────────────────

const CC_PROPERTIES = `<?xml version="1.0" encoding="UTF-8"?>
<Properties>
  <Property>
    <UPRN>100000000001</UPRN>
    <Address>1 EXAMPLE ROAD
EXAMPLETOWN
STAFFORDSHIRE
ZZ1 1ZZ</Address>
    <Latitude>52.7</Latitude>
    <Longitude>-2.0</Longitude>
  </Property>
  <Property>
    <UPRN>100000000002</UPRN>
    <Address>2 EXAMPLE ROAD
EXAMPLETOWN
ZZ1 1ZZ</Address>
  </Property>
</Properties>`;

const CC_DATES = `<?xml version="1.0" encoding="UTF-8"?>
<GetCollectionByUprnAndDateResponse xmlns="http://webservices.example/">
  <GetCollectionByUprnAndDateResult>
    <ErrorCode>0</ErrorCode>
    <SuccessFlag>true</SuccessFlag>
    <Collections>
      <Collection><Service>Refuse Collection Service</Service><Schedule>WedFort2</Schedule><Date>16/12/2026 00:00:00</Date></Collection>
      <Collection><Service>Food Waste Collection Service</Service><Schedule>Wed</Schedule><Date>23/12/2026 00:00:00</Date></Collection>
      <Collection><Service>Refuse Collection Service</Service><Schedule>WedFort2</Schedule><Date>23/12/2026 00:00:00</Date></Collection>
      <Collection><Service>Recycle Collection Service</Service><Schedule>WedFort1</Schedule><Date>30/12/2026 00:00:00</Date></Collection>
      <Collection><Service>Garden Waste Collection Service</Service><Schedule>WedFort1</Schedule><Date>06/01/2027 00:00:00</Date></Collection>
    </Collections>
  </GetCollectionByUprnAndDateResult>
</GetCollectionByUprnAndDateResponse>`;

const CC_NONE = `<?xml version="1.0"?><GetCollectionByUprnAndDateResponse><GetCollectionByUprnAndDateResult>
<ErrorCode>6</ErrorCode><ErrorDescription>No results returned</ErrorDescription><SuccessFlag>false</SuccessFlag>
</GetCollectionByUprnAndDateResult></GetCollectionByUprnAndDateResponse>`;

describe('Cannock Chase', () => {
  it('parses multi-line addresses without the postcode line', () => {
    const out = parseCannockChaseAddresses(CC_PROPERTIES, PC);
    expect(out).toEqual([
      { uprn: '100000000001', display: '1 Example Road, Exampletown, Staffordshire', postcode: PC },
      { uprn: '100000000002', display: '2 Example Road, Exampletown', postcode: PC },
    ]);
    expect(parseCannockChaseAddresses('<?xml version="1.0"?>\n<Properties/>', PC)).toEqual([]);
  });

  it('maps services to bins and drops past dates', () => {
    const out = parseCannockChaseCollections(CC_DATES, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-23', 'food', 'unknown', 'weekly'],
      ['2026-12-23', 'general', 'green', 'fortnightly'],
      ['2026-12-30', 'recycling', 'blue', 'fortnightly'],
      ['2027-01-06', 'garden', 'brown', 'fortnightly'],
    ]);
  });

  it('treats "no results" as an empty schedule and other errors as failures', () => {
    expect(parseCannockChaseCollections(CC_NONE, NOW)).toEqual([]);
    expect(() => parseCannockChaseCollections(CC_NONE.replace('<ErrorCode>6', '<ErrorCode>9'), NOW)).toThrow();
    expect(() => parseCannockChaseCollections('<html>oops</html>', NOW)).toThrow();
  });

  it('posts the two form calls', async () => {
    fakeNow();
    const fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      const body = new URLSearchParams(String(init?.body));
      expect(init?.method).toBe('POST');
      if (body.get('Method') === 'PostcodeProperties') {
        expect(body.get('Postcode')).toBe(PC);
        return new Response(CC_PROPERTIES, { status: 200 });
      }
      expect(body.get('Method')).toBe('CollectionDates');
      expect(body.get('UPRN')).toBe('100000000001');
      return new Response(CC_DATES, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const addresses = await cannockChaseAdapter.lookupAddresses(PC);
    const out = await cannockChaseAdapter.getCollections(addresses[0]);
    expect(out).toHaveLength(4);
  });

  it('rejects when the address lookup answers 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
    await expect(cannockChaseAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

