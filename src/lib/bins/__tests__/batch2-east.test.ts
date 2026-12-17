// Synthetic tests for the North/West Northamptonshire, North East Lincolnshire,
// North Lincolnshire and Thurrock adapters. fetch is faked; nothing leaves the
// process. Postcodes, UPRNs and addresses are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  eventsToCollections as nnEvents,
  northNorthamptonshireAdapter,
  parseDotNetDate,
} from '../adapters/north-northamptonshire';
import {
  itemsToCollections as wnItems,
  rowsToAddresses as wnAddresses,
  westNorthamptonshireAdapter,
} from '../adapters/west-northamptonshire';
import {
  colourFromHex,
  extractNonce,
  northEastLincolnshireAdapter,
  parseScheduleEvents,
  rowsToAddresses as neAddresses,
} from '../adapters/north-east-lincolnshire';
import {
  locationsToAddresses as nlAddresses,
  northLincolnshireAdapter,
  rowsToCollections as nlRows,
} from '../adapters/north-lincolnshire';
import {
  classifyBartecName,
  rowsToCollections as thRows,
  thurrockAdapter,
} from '../adapters/thurrock';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');
const ms = (iso: string) => `/Date(${Date.parse(`${iso}T23:59:59Z`)})/`;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── North Northamptonshire ───────────────────────────────────────────────────

describe('North Northamptonshire', () => {
  const EVENTS = [
    { title: 'Empty Bin Refuse bin 240l', start: ms('2026-12-10'), color: 'rgb(0,0,0)' },
    { title: 'Empty KBC Bin Recycling 240l ( x2 )', start: ms('2026-12-22'), color: 'rgb(192,192,192)' },
    { title: 'Empty Garden 240L', start: ms('2026-12-22'), color: 'rgb(192,192,192)' },
    { title: 'Empty Bin Refuse bin 240l', start: ms('2026-12-30'), color: 'rgb(0,0,0)' },
    { title: 'Empty CBC Bin Authorised bin (offensive)', start: ms('2026-12-30'), color: 'rgb(0,0,0)' },
  ];

  it('reads .NET dates as the UTC calendar day', () => {
    expect(parseDotNetDate(ms('2027-06-15'))).toBe('2027-06-15');
    expect(parseDotNetDate('nonsense')).toBeNull();
  });

  it('keeps upcoming events and maps bin types', () => {
    const out = nnEvents(EVENTS, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'recycling'],
      ['2026-12-22', 'garden'],
      ['2026-12-30', 'general'],
      ['2026-12-30', 'clinical'],
    ]);
    expect(out[0].notes).toBe('Recycling 240l (x2)');
  });

  it('looks up addresses then collections', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/premiselist/')) {
        return json({ recordCount: 2, data: [
          { UPRN: '100000001', Address: '1 Example Road, Testtown, ZZ1 1ZZ' },
          { UPRN: '100000002', Address: '2 Example Road, Testtown, ZZ1 1ZZ' },
        ] });
      }
      return json(EVENTS);
    }));
    const addresses = await northNorthamptonshireAdapter.lookupAddresses('zz1 1zz');
    expect(addresses.map(a => a.uprn)).toEqual(['100000001', '100000002']);
    expect(urls[0]).toBe('https://cms.northnorthants.gov.uk/bin-collection-search/premiselist/ZZ1%201ZZ');
    const out = await northNorthamptonshireAdapter.getCollections(addresses[1]);
    expect(out).toHaveLength(4);
    expect(urls[1]).toMatch(/calendarevents\/100000002\/2026-12-17\/\d{4}-\d{2}-\d{2}$/);
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 502 })));
    await expect(northNorthamptonshireAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 502/);
  });
});

// ── West Northamptonshire ────────────────────────────────────────────────────

describe('West Northamptonshire', () => {
  it('keeps West addresses only', () => {
    const out = wnAddresses([
      { uprn: 100000001, single_line_address: '1 Example Road, Testtown, ZZ1 1ZZ', unitary: 'West', postcode: 'zz1 1zz' },
      { uprn: 100000002, single_line_address: '2 Example Road, Testtown, ZZ1 1ZZ', unitary: 'North', postcode: 'zz1 1zz' },
    ], PC);
    expect(out).toEqual([{ uprn: '100000001', display: '1 Example Road, Testtown, ZZ1 1ZZ', postcode: PC }]);
  });

  it('maps collection item types and drops past dates', () => {
    const out = wnItems([
      { date: '2026-12-16', type: 'refuse' },
      { date: '2026-12-17', type: 'recycling' },
      { date: '2026-12-17', type: 'garden' },
      { date: '2026-12-21', type: 'food' },
      { date: '2026-12-28', type: 'refuse' },
      { date: '2026-12-28', type: 'recycling-boxes' },
    ], NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-17', 'recycling'],
      ['2026-12-17', 'garden'],
      ['2026-12-21', 'food'],
      ['2026-12-28', 'general'],
      ['2026-12-28', 'recycling'],
    ]);
  });

  it('calls the address search and the waste API', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/address-search/')) {
        return json({ total_pages: 1, addresses: [{ uprn: 100000001, single_line_address: '1 Example Road', unitary: 'West' }] });
      }
      return json({ uprn: '100000001', collectionItems: [{ date: '2026-12-18', type: 'refuse' }], calendar: '' });
    }));
    const [addr] = await westNorthamptonshireAdapter.lookupAddresses(PC);
    expect(urls[0]).toMatch(/^https:\/\/api\.westnorthants\.digital\/address-search\/postcode\/ZZ11ZZ\?/);
    const out = await westNorthamptonshireAdapter.getCollections(addr);
    expect(urls[1]).toBe('https://api.westnorthants.digital/openapi/v1/unified-waste-collections/100000001');
    expect(out).toEqual([{ bin_type: 'general', date: '2026-12-18', colour: 'black', frequency: 'unknown', notes: 'Waste' }]);
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('err', { status: 500 })));
    await expect(westNorthamptonshireAdapter.getCollections({ uprn: '1', display: 'x', postcode: PC })).rejects.toThrow(/HTTP 500/);
  });
});

// ── North East Lincolnshire ──────────────────────────────────────────────────

const NE_PAGE = `<html><script>var nelincsSearch = {"ajaxUrl":"https://www.nelincs.gov.uk/wp-admin/admin-ajax.php","nonce":"abc123"};</script>
<div class="alert alert-info font-weight-bold d-none" role="alert"> The bin collection schedule is currently unavailable whilst we perform scheduled maintenance </div>
<h1>Refuse collection schedule</h1></html>`;

const NE_SCHEDULE = `${NE_PAGE}<script>
var calendar = new FullCalendar.Calendar(calendarEl, { initialView: 'dayGridMonth', timeZone: 'UTC',
eventSources: [ {events: [{title : 'Cans, Plastic &amp; Glass',start : '2026-12-10',allDay: true,},{title : 'Cans, Plastic &amp; Glass',start : '2026-12-18',allDay: true,},],color: '#000',textcolor: '#fff'},
{events: [{title : 'Household Waste',start : '2026-12-25',allDay: true,},],color: '#15651C',textcolor: '#fff'},
{events: [{title : 'Paper',start : '2027-01-01',allDay: true,},],color: '#1C5682',textcolor: '#fff'}, ] });
</script>`;

describe('North East Lincolnshire', () => {
  it('finds the search nonce', () => {
    expect(extractNonce(NE_PAGE)).toBe('abc123');
  });

  it('drops search rows for other postcodes', () => {
    const out = neAddresses([
      { address: '1 Example Road, Testtown, ZZ1 1ZZ', uprn: '11111111' },
      { address: '9 Other Road, Testtown, ZZ9 9ZZ', uprn: '22222222' },
    ], PC);
    expect(out.map(a => a.uprn)).toEqual(['11111111']);
  });

  it('parses the inline calendar', () => {
    const events = parseScheduleEvents(NE_SCHEDULE);
    expect(events).toHaveLength(4);
    expect(events[0]).toEqual({ title: 'Cans, Plastic & Glass', date: '2026-12-10', color: '#000' });
    expect(colourFromHex('#15651C')).toBe('green');
    expect(colourFromHex('#1C5682')).toBe('blue');
  });

  it('looks up addresses and returns upcoming collections', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('admin-ajax.php')) {
        return json({ intent: 'address', addresses: [{ address: '1 Example Road, Testtown, ZZ1 1ZZ', uprn: '11111111' }], pages: [] });
      }
      if (url.includes('?uprn=')) return new Response(NE_SCHEDULE, { status: 200 });
      return new Response(NE_PAGE, { status: 200 });
    }));
    const [addr] = await northEastLincolnshireAdapter.lookupAddresses(PC);
    expect(addr.uprn).toBe('11111111');
    expect(new URL(urls[1]).searchParams.get('nonce')).toBe('abc123');
    expect(new URL(urls[1]).searchParams.get('q')).toBe(PC);
    const out = await northEastLincolnshireAdapter.getCollections(addr);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'recycling', 'black'],
      ['2026-12-25', 'general', 'green'],
      ['2027-01-01', 'recycling', 'blue'],
    ]);
  });

  it('throws when the maintenance notice is showing', async () => {
    const page = NE_SCHEDULE.replace(' d-none', '');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(page, { status: 200 })));
    await expect(northEastLincolnshireAdapter.getCollections({ uprn: '11111111', display: 'x', postcode: PC }))
      .rejects.toThrow(/maintenance/);
  });

  it('throws when the nonce is missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html></html>', { status: 200 })));
    await expect(northEastLincolnshireAdapter.lookupAddresses(PC)).rejects.toThrow(/nonce/);
  });
});

// ── North Lincolnshire ───────────────────────────────────────────────────────

describe('North Lincolnshire', () => {
  const ROWS = [
    { CollectionDate: '2026-12-14', BinCodeDescription: 'General waste wheeled bin' },
    { CollectionDate: '2026-12-21', BinCodeDescription: 'General waste wheeled bin' },
    { CollectionDate: '2026-12-21', BinCodeDescription: 'Brown garden waste wheeled bin' },
    { CollectionDate: '2026-12-28', BinCodeDescription: 'Plastic and cardboard wheeled bin' },
    { CollectionDate: '2026-12-28', BinCodeDescription: 'Blue kerbside box - paper' },
    { CollectionDate: '2026-12-28', BinCodeDescription: 'Green kerbside box - cans, glass and aluminium foil' },
    { CollectionDate: '2026-12-28', BinCodeDescription: 'Textiles Bag' },
    { CollectionDate: '2027-01-04', BinCodeDescription: 'Recycling Plastic/card/cans' },
  ];

  it('keeps search rows in the requested postcode', () => {
    const out = nlAddresses([
      { uprn: '100000001', display: '1 Example Road, Testtown, ZZ1 1ZZ', postcode: 'ZZ1 1ZZ' },
      { uprn: '100000002', display: '1 Example Road, Testtown, ZZ1 1ZY', postcode: 'ZZ1 1ZY' },
    ], PC);
    expect(out.map(a => a.uprn)).toEqual(['100000001']);
  });

  it('maps bins, keeps both recycling streams and hides textiles', () => {
    const out = nlRows(ROWS, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-21', 'general'],
      ['2026-12-21', 'garden'],
      ['2026-12-28', 'recycling'],
      ['2026-12-28', 'recycling'],
      ['2026-12-28', 'glass'],
      ['2027-01-04', 'recycling'],
    ]);
  });

  it('calls the gazetteer search and the collections endpoint', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/findlocation/')) {
        return json({ count: 1, msg: 'OK', Results: [{ uprn: '100000001', display: '1 Example Road', postcode: 'ZZ1 1ZZ' }] });
      }
      return json({ Collections: ROWS });
    }));
    const [addr] = await northLincolnshireAdapter.lookupAddresses(PC);
    expect(new URL(urls[0]).searchParams.get('search_term')).toBe(PC);
    const out = await northLincolnshireAdapter.getCollections(addr);
    expect(new URL(urls[1]).searchParams.get('uprn')).toBe('100000001');
    expect(out).toHaveLength(6);
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('err', { status: 503 })));
    await expect(northLincolnshireAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});

// ── Thurrock ─────────────────────────────────────────────────────────────────

describe('Thurrock', () => {
  it('classifies Bartec job names', () => {
    expect(classifyBartecName('Domestic Empty Recycling 240')).toMatchObject({ bin_type: 'recycling', colour: 'blue' });
    expect(classifyBartecName('Domestic Empty Refuse 180')).toMatchObject({ bin_type: 'general', colour: 'grey' });
    expect(classifyBartecName('EMPTY Refuse 1100')).toMatchObject({ bin_type: 'general', colour: 'black' });
    expect(classifyBartecName('Domestic Empty Compost 240')).toMatchObject({ bin_type: 'garden', colour: 'brown' });
    expect(classifyBartecName('Domestic Empty 23L Food Caddy BR')).toMatchObject({ bin_type: 'food', colour: 'green' });
    expect(classifyBartecName('Empty Bin Refuse Bags')).toMatchObject({ bin_type: 'general', colour: 'black' });
  });

  it('drops past dates and "No result" rows', () => {
    const out = thRows([
      { Name: 'Domestic Empty Refuse 180', ScheduledStart: '2026-12-10T07:00:00' },
      { Name: 'Domestic Empty Recycling 240', ScheduledStart: '2026-12-17T07:00:00' },
      { Name: 'No result', ScheduledStart: 'No result' },
    ], NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([['2026-12-17', 'recycling']]);
  });

  function stubAchieve() {
    const bodies: Record<string, unknown> = {};
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/authapi/isauthenticated') return json({ 'auth-session': 'sid123' });
      const id = url.searchParams.get('id') ?? '';
      expect(url.searchParams.get('sid')).toBe('sid123');
      bodies[id] = JSON.parse(String(init?.body));
      if (id === '67f50a0b2b240') {
        return json({ integration: { transformed: { rows_data: {
          0: { uprn: '100000001', display: '1 Example Road, Testtown, ZZ1 1ZZ', postcode: 'ZZ1 1ZZ' },
          1: { uprn: '100000002', display: '2 Example Road, Testtown, ZZ1 1ZZ', postcode: 'ZZ1 1ZZ' },
        } } } });
      }
      if (id === '5f68c66dcc8f6') {
        return json({ integration: { transformed: { rows_data: { 0: { AuthenticateResponse: 'tok' } } } } });
      }
      if (id === '6836e0d463cd2') {
        return json({ integration: { transformed: { rows_data: {
          0: { Name: 'Domestic Empty Recycling 240', ScheduledStart: '2026-12-17T07:00:00' },
          1: { Name: 'Domestic Empty Refuse 180', ScheduledStart: '2026-12-24T07:00:00' },
        } } } });
      }
      return json({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    return bodies;
  }

  it('looks up addresses through the form lookup', async () => {
    const bodies = stubAchieve();
    const out = await thurrockAdapter.lookupAddresses('zz11zz');
    expect(out.map(a => a.uprn)).toEqual(['100000001', '100000002']);
    expect(bodies['67f50a0b2b240']).toEqual({ formValues: { 'Section 1': { postcode_search: { value: 'ZZ11ZZ' } } } });
  });

  it('authenticates with Bartec then fetches the schedule', async () => {
    const bodies = stubAchieve();
    const out = await thurrockAdapter.getCollections({ uprn: '100000002', display: 'x', postcode: PC });
    expect(out.map(c => [c.date, c.bin_type])).toEqual([['2026-12-17', 'recycling'], ['2026-12-24', 'general']]);
    const sent = (bodies['6836e0d463cd2'] as { formValues: Record<string, Record<string, { value: string }>> })
      .formValues['Section 1'];
    expect(sent.AuthenticateResponse.value).toBe('tok');
    expect(sent.LookupUPRN.value).toBe('100000002');
    expect(sent.MinLimitDate.value).toBe('2026-12-17');
  });

  it('throws when the form session cannot start', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('blocked', { status: 403 })));
    await expect(thurrockAdapter.lookupAddresses(PC)).rejects.toThrow(/session/);
  });
});
