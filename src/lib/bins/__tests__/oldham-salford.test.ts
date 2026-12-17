// Synthetic tests for the Oldham and Salford adapters. fetch is faked;
// nothing leaves the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  oldhamAdapter,
  parseOldhamAddresses,
  parseOldhamCollections,
} from '../adapters/oldham';
import {
  formatSalfordAddress,
  parseSalfordAddresses,
  parseSalfordIcs,
  parseSalfordResultsPage,
  salfordAdapter,
} from '../adapters/salford';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── Oldham ───────────────────────────────────────────────────────────────────

const OLDHAM_ADDRESSES = [
  { uprn: '', address: 'Choose your address' },
  { uprn: '100000001', address: '1 Example Road, Oldham' },
  { uprn: '100000002', address: '2  Example Road, Oldham' },
  { uprn: '100000002', address: '2 Example Road, Oldham' },
  { uprn: '0', address: 'Unknown' },
];

const OLDHAM_PROPERTY = {
  uprn: '100000001',
  collectionDay: 'Wednesday',
  collectionsStatus: 'found',
  collections: [
    { date: '2026-12-09', bin: 'Grey', day: 'Wednesday' },
    { date: '2026-12-23', bin: 'Blue', day: 'Wednesday' },
    { date: '2026-12-23', bin: 'Brown', day: 'Wednesday' },
    { date: '2026-12-23', bin: 'Green', day: 'Wednesday' },
    { date: '2026-12-23', bin: 'Green', day: 'Wednesday' },
    { date: '2026-12-30', bin: 'Grey', day: 'Wednesday' },
    { date: '2027-01-06', bin: 'Purple', day: 'Wednesday' },
  ],
  round: { label: 'Wednesday A', calendarUrl: 'https://example.invalid/cal.pdf', key: 'k' },
};

describe('Oldham parsing', () => {
  it('drops placeholder, blank and duplicate address rows', () => {
    const out = parseOldhamAddresses(OLDHAM_ADDRESSES, PC);
    expect(out).toEqual([
      { uprn: '100000001', display: '1 Example Road, Oldham', postcode: PC },
      { uprn: '100000002', display: '2 Example Road, Oldham', postcode: PC },
    ]);
    expect(parseOldhamAddresses({ error: 'x' }, PC)).toEqual([]);
  });

  it('maps colour-only labels to bin types and drops past dates', () => {
    const out = parseOldhamCollections(OLDHAM_PROPERTY, NOW);
    expect(out.map(c => [c.date, c.colour, c.bin_type])).toEqual([
      ['2026-12-23', 'blue', 'recycling'],
      ['2026-12-23', 'brown', 'recycling'],
      ['2026-12-23', 'green', 'garden'],
      ['2026-12-30', 'grey', 'general'],
      ['2027-01-06', 'purple', 'other'],
    ]);
    expect(out[0].notes).toMatch(/paper/i);
    expect(out[1].notes).toMatch(/glass/i);
  });
});

describe('oldhamAdapter', () => {
  it('calls the bin service for addresses and collections', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      urls.push(url.searchParams.get('action') ?? '');
      expect(url.hostname).toBe('services.oldham.gov.uk');
      if (url.searchParams.get('action') === 'addresses') {
        expect(url.searchParams.get('postcode')).toBe(PC);
        return Response.json(OLDHAM_ADDRESSES);
      }
      expect(url.searchParams.get('uprn')).toBe('100000001');
      return Response.json(OLDHAM_PROPERTY);
    }));

    const addresses = await oldhamAdapter.lookupAddresses('zz1  1zz');
    expect(addresses).toHaveLength(2);
    const collections = await oldhamAdapter.getCollections(addresses[0]);
    expect(collections).toHaveLength(5);
    expect(urls).toEqual(['addresses', 'property']);
  });

  it('returns no collections for an unknown UPRN (404)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'not found' }, { status: 404 })));
    expect(await oldhamAdapter.getCollections({ uprn: '100000009', display: 'x', postcode: PC })).toEqual([]);
  });

  it('throws when the service is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 502 })));
    await expect(oldhamAdapter.lookupAddresses(PC)).rejects.toThrow(/502/);
  });
});

// ── Salford ──────────────────────────────────────────────────────────────────

const SALFORD_SEARCH_PAGE =
  '<html><form><input name="__RequestVerificationToken" type="hidden" value="tok123" /></form></html>';

const SALFORD_REPLY = JSON.stringify({
  result: 'success',
  count: '2',
  query: PC,
  addresses: [
    { uprn: '100000001', address: '1 EXAMPLE ROAD, SALFORD, ZZ1 1ZZ' },
    { uprn: '100000002', address: 'FLAT 2, 3 EXAMPLE ROAD, SALFORD, ZZ1 1ZZ' },
  ],
});

const ev = (summary: string, description: string, ymd: string) =>
  `BEGIN:VEVENT\r\nSUMMARY:${summary}\r\nDESCRIPTION:${description}\r\nDTSTART; VALUE = DATE:${ymd}\r\nDTEND; VALUE = DATE:${ymd}\r\nEND:VEVENT\r\n`;

const SALFORD_ICS =
  'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALDESC:Calendar of bin collections\r\n' +
  ev('Black bin collection', 'Domestic Waste Collection Service', '20261210') +
  ev('Black bin collection', 'Domestic Waste Collection Service', '20261223') +
  ev('Black bin collection', 'Domestic Waste Collection Service', '20261223') +
  ev('Blue bin collection', 'Recycling Collection Service (Paper and Card)', '20261223') +
  ev('Pink lidded bin or outdoor food bin collection', 'Food and Garden Waste Collection Service', '20261223') +
  ev('Brown bin collection', 'Recycling Collection Service (Bottle and Can)', '20261230') +
  'END:VCALENDAR\r\n';

const SALFORD_RESULTS =
  '<main><h2>Your further collections</h2><div class="row">' +
  '<div><p><strong>Domestic waste:</strong></p><ul><li>Wednesday 09 December 2026</li><li>Wednesday 23 December 2026</li><li>Wednesday 23 December 2026</li></ul></div>' +
  '<div><p><strong>Blue recycling (paper and card):</strong></p><ul><li>Wednesday 23 December 2026</li></ul></div>' +
  '<div><p><strong>Food and garden waste:</strong></p><ul><li>Wednesday 30 December 2026</li></ul></div>' +
  '<div><p><strong>Brown recycling (bottles and cans):</strong></p><ul><li>Wednesday 30 December 2026</li></ul></div>' +
  '</div><h2>Downloadable documents</h2></main>';

const EXPECTED_ICS = [
  ['2026-12-23', 'black', 'general'],
  ['2026-12-23', 'blue', 'recycling'],
  ['2026-12-23', 'pink', 'garden'],
  ['2026-12-30', 'brown', 'recycling'],
];

describe('Salford parsing', () => {
  it('formats addresses the way the council page does', () => {
    expect(formatSalfordAddress('FLAT 2, 3 EXAMPLE ROAD, SALFORD, zz1 1zz')).toBe('Flat 2, 3 Example Road, Salford, ZZ1 1ZZ');
  });

  it('reads the address search reply, including a double-encoded one', () => {
    const out = parseSalfordAddresses(SALFORD_REPLY, PC);
    expect(out.map(a => a.uprn)).toEqual(['100000001', '100000002']);
    expect(out[0].display).toBe('1 Example Road, Salford, ZZ1 1ZZ');
    expect(parseSalfordAddresses(JSON.stringify(SALFORD_REPLY), PC)).toHaveLength(2);
    expect(parseSalfordAddresses('{"result":"error"}', PC)).toEqual([]);
    expect(parseSalfordAddresses('not json', PC)).toEqual([]);
  });

  it('parses the iCalendar feed, drops past dates and keeps both recycling bins', () => {
    const out = parseSalfordIcs(SALFORD_ICS, NOW);
    expect(out.map(c => [c.date, c.colour, c.bin_type])).toEqual(EXPECTED_ICS);
  });

  it('parses the results page lists as a fallback', () => {
    const out = parseSalfordResultsPage(SALFORD_RESULTS, NOW);
    expect(out.map(c => [c.date, c.colour, c.bin_type])).toEqual([
      ['2026-12-23', 'black', 'general'],
      ['2026-12-23', 'blue', 'recycling'],
      ['2026-12-30', 'brown', 'recycling'],
      ['2026-12-30', 'pink', 'garden'],
    ]);
    expect(parseSalfordResultsPage('<p>No collection dates were found for the selected property.</p>', NOW)).toEqual([]);
  });
});

describe('salfordAdapter', () => {
  it('sends the page token and cookie with the address search', async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') {
        expect(url).toBe('https://www.salford.gov.uk/umbraco/api/SalfordAPI/AddressSearch');
        const h = init.headers as Record<string, string>;
        expect(h.RequestVerificationToken).toBe('tok123');
        expect(h.Cookie).toBe('.AspNetCore.Antiforgery.abc=cookieval; UMB_SESSION=s1');
        expect(new URLSearchParams(String(init.body)).get('QueryStr')).toBe(PC);
        return new Response(SALFORD_REPLY, { status: 200, headers: { 'content-type': 'text/plain' } });
      }
      const headers = new Headers();
      headers.append('set-cookie', '.AspNetCore.Antiforgery.abc=cookieval; path=/; samesite=strict; httponly');
      headers.append('set-cookie', 'UMB_SESSION=s1; path=/');
      return new Response(SALFORD_SEARCH_PAGE, { status: 200, headers });
    });
    vi.stubGlobal('fetch', fetchMock);

    const addresses = await salfordAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reads collections from the iCalendar feed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchMock = vi.fn(async (input: string | URL) => {
      expect(String(input)).toContain('GetBinCollectionsICS/?UPRN=100000001');
      return new Response(SALFORD_ICS, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await salfordAdapter.getCollections({ uprn: '100000001', display: 'x', postcode: PC });
    expect(out.map(c => [c.date, c.colour, c.bin_type])).toEqual(EXPECTED_ICS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the results page when the feed is empty', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('GetBinCollectionsICS')) return new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
      expect(url).toContain('your-bin-collections/?UPRN=100000001');
      return new Response(SALFORD_RESULTS);
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await salfordAdapter.getCollections({ uprn: '100000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ignores non-numeric UPRNs without calling the council', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await salfordAdapter.getCollections({ uprn: 'abc', display: 'x', postcode: PC })).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
