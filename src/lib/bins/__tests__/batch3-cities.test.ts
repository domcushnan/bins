// Synthetic tests for the Cambridge, Norwich, Oxford and St Albans adapters.
// fetch is faked; nothing leaves the process. Postcodes, UPRNs and addresses
// are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cambridgeAdapter,
  parseCollections as parseCambridge,
  rowsToAddresses as cambridgeRows,
} from '../adapters/cambridge';
import {
  norwichAdapter,
  parseCollections as parseNorwich,
  parseProperties,
  propertyId,
} from '../adapters/norwich';
import {
  oxfordAdapter,
  parseAddresses as parseOxfordAddresses,
  parseCollections as parseOxford,
} from '../adapters/oxford';
import {
  parseAddresses as parseStAlbansAddresses,
  parseServices,
  stAlbansAdapter,
} from '../adapters/st-albans';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

function freezeClock() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── Cambridge ────────────────────────────────────────────────────────────────

const CAM_ROWS = [
  { id: '900000001', houseNumber: '1', street: 'EXAMPLE ROAD', town: 'CAMBRIDGE', postCode: 'ZZ11ZZ' },
  { id: '900000002', houseNumber: '2A', street: 'EXAMPLE ROAD', town: 'CAMBRIDGE', postCode: 'ZZ11ZZ' },
  { id: 'not-a-uprn', houseNumber: '3', street: 'EXAMPLE ROAD', town: 'CAMBRIDGE', postCode: 'ZZ11ZZ' },
];

const CAM_COLLECTIONS = {
  collections: [
    { date: '2026-12-10T00:00:00Z', roundTypes: ['DOMESTIC'] },
    { date: '2026-12-18T00:00:00Z', roundTypes: ['ORGANIC', 'RECYCLE', 'FOOD'] },
    { date: '2026-12-21T00:00:00Z', roundTypes: ['DOMESTIC', 'FOOD'] },
    { date: '2027-01-04T00:00:00Z', roundTypes: ['MYSTERY'] },
  ],
  showFoodWasteCollectionsFrom: '2026-12-20T00:00:00',
};

describe('Cambridge', () => {
  it('maps API rows to addresses and skips non-numeric ids', () => {
    const out = cambridgeRows(CAM_ROWS, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(out[0]).toEqual({ uprn: '900000001', display: '1 Example Road, Cambridge', postcode: 'ZZ11ZZ' });
  });

  it('expands rounds per date, drops past dates and food before its start date', () => {
    const out = parseCambridge(CAM_COLLECTIONS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'garden', 'green'],
      ['2026-12-18', 'recycling', 'blue'],
      ['2026-12-21', 'general', 'black'],
      ['2026-12-21', 'food', 'unknown'],
      ['2027-01-04', 'other', 'unknown'],
    ]);
  });

  it('calls the address and collection endpoints', async () => {
    freezeClock();
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/address/search/')) return new Response(JSON.stringify(CAM_ROWS), { status: 200 });
      return new Response(JSON.stringify(CAM_COLLECTIONS), { status: 200 });
    }));
    const addresses = await cambridgeAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    expect(urls[0]).toContain('postCode=ZZ11ZZ');
    const out = await cambridgeAdapter.getCollections(addresses[0]);
    expect(out).toHaveLength(5);
    expect(urls[1]).toContain('/collection/search/900000001/');
  });

  it('treats a 400 with an empty list as no addresses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 400 })));
    await expect(cambridgeAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('throws on a server error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"down"}', { status: 500 })));
    await expect(cambridgeAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
    await expect(
      cambridgeAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC }),
    ).rejects.toThrow(/HTTP 500/);
  });
});

// ── Norwich ──────────────────────────────────────────────────────────────────

const NW_BASE = 'https://bnr-wrp.whitespacews.com/';
const NW_MENU =
  '<a href="https://bnr-wrp.whitespacews.com?Track=T1&amp;serviceID=B&amp;seq=1">History</a>' +
  '<a href="https://bnr-wrp.whitespacews.com?Track=T1&amp;serviceID=A&amp;seq=1">View my collections</a>';
const NW_FORM =
  '<form action="https://bnr-wrp.whitespacews.com/mop.php?serviceID=A&amp;Track=T1&amp;seq=2" method="post">' +
  '<input id="address_postcode" name="address_postcode"></form>';
const NW_LIST = `<ul>
  <li><a class="app-subnav__link" href="mop.php?Track=T1&amp;serviceID=A&amp;seq=3&amp;pIndex=4" aria-label="x">1, EXAMPLE ROAD, NORWICH, NORFOLK, ZZ1 1ZZ</a></li>
  <li><a class="app-subnav__link" href="mop.php?Track=T1&amp;serviceID=A&amp;seq=3&amp;pIndex=1" aria-label="x">2, EXAMPLE ROAD, NORWICH, NORFOLK, ZZ1 1ZZ</a></li>
</ul>`;
const nwItem = (date: string, name: string) => `
  <ul class="displayinlineblock justifycontentleft">
    <li><img src="img/${name}.png" alt="Collection Item" /></li>
    <li tabIndex="0"><p class="colorblack">${date}</p></li>
    <li tabIndex="0"><p class="colorblack">${name}</p></li>
  </ul><hr>`;
const NW_SCHEDULE =
  '<section role="tabpanel" id="scheduled-collections">' +
  '<h2>Upcoming</h2>' +
  nwItem('10/12/2026', 'Domestic Waste Collection Service') +
  nwItem('18/12/2026', 'Food Waste Collection Service') +
  nwItem('18/12/2026', 'Recycling Collection Service') +
  nwItem('24/12/2026', 'Domestic Waste Collection Service') +
  nwItem('02/01/2027', 'Garden Waste Collection Service') +
  '</section><section id="other"><ul><li><p>12/01/2027</p></li><li><p>Ignored</p></li></ul></section>';

describe('Norwich', () => {
  it('parses the property list into hashed ids and tidy addresses', () => {
    const props = parseProperties(NW_LIST);
    expect(props).toHaveLength(2);
    expect(props[0].display).toBe('1, Example Road, Norwich, ZZ1 1ZZ');
    expect(props[0].id).toBe(propertyId('1, EXAMPLE ROAD, NORWICH, NORFOLK, ZZ1 1ZZ'));
    expect(props[0].id).toMatch(/^wrp-[0-9a-f]{16}$/);
    expect(props[0].id).not.toBe(props[1].id);
    expect(props[1].href).toBe('mop.php?Track=T1&serviceID=A&seq=3&pIndex=1');
  });

  it('parses upcoming collections from the scheduled panel only', () => {
    const out = parseNorwich(NW_SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'food', 'unknown'],
      ['2026-12-18', 'recycling', 'blue'],
      ['2026-12-24', 'general', 'black'],
      ['2027-01-02', 'garden', 'brown'],
    ]);
  });

  function stubPortal() {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (method === 'POST') {
        expect(new URLSearchParams(String(init?.body)).get('address_postcode')).toBe(PC);
        return new Response(NW_LIST, { status: 200 });
      }
      if (url.includes('pIndex=1')) return new Response(NW_SCHEDULE, { status: 200 });
      if (url.includes('serviceID=A')) return new Response(NW_FORM, { status: 200 });
      return new Response(NW_MENU, { status: 200, headers: { 'set-cookie': 'PHPSESSID=abc; path=/' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    return { fetchMock, calls };
  }

  it('looks up addresses through the portal flow', async () => {
    const { calls } = stubPortal();
    const out = await norwichAdapter.lookupAddresses('zz1 1zz');
    expect(out).toHaveLength(2);
    expect(out[0].postcode).toBe(PC);
    expect(calls[0]).toBe(`GET ${NW_BASE}`);
    expect(calls[1]).toContain('serviceID=A');
    expect(calls[2]).toMatch(/^POST https:\/\/bnr-wrp\.whitespacews\.com\/mop\.php\?serviceID=A&Track=T1&seq=2$/);
  });

  it('finds the property by its id and returns its collections', async () => {
    freezeClock();
    const { fetchMock, calls } = stubPortal();
    const uprn = propertyId('2, EXAMPLE ROAD, NORWICH, NORFOLK, ZZ1 1ZZ');
    const out = await norwichAdapter.getCollections({ uprn, display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
    expect(calls.at(-1)).toBe(`GET ${NW_BASE}mop.php?Track=T1&serviceID=A&seq=3&pIndex=1`);
    const cookies = fetchMock.mock.calls.map(c => (c[1]?.headers as Record<string, string>)?.Cookie);
    expect(cookies.some(c => c?.includes('PHPSESSID=abc'))).toBe(true);
  });

  it('throws when the stored property is no longer listed', async () => {
    stubPortal();
    await expect(
      norwichAdapter.getCollections({ uprn: 'wrp-0000000000000000', display: 'x', postcode: PC }),
    ).rejects.toThrow(/no longer listed/);
  });

  it('throws when the portal is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(norwichAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});

// ── Oxford ───────────────────────────────────────────────────────────────────

const OX_Q = 'q6ad4e3bf432c83230a0347a6eea6c805c672efeb';
const oxForm = (token: string, page: string, inner = '') =>
  `<html><svg><path d="M0"></path></svg><form method="post" action="/xfp/form/142">` +
  `<input type="hidden" name="__token" value="${token}" />` +
  `<input type="hidden" name="page" id="page" value="${page}" class="">${inner}</form></html>`;
const OX_SELECT = `<select name="${OX_Q}_1_0" id="${OX_Q}_1_0">
  <option value="" selected="selected">Please choose...</option>
  <option value="900000011" data-xfp="true">1 Example Road, Oxford</option>
  <option value="900000012" data-xfp="true">Flat 2, 3 Example &amp; Co Road, Oxford</option>
  <option value="0" data-xfp="false">I cannot find my property</option>
</select>`;
const OX_RESULTS = `
  <p><img alt="Residual waste bin" src="/images/GreenRefuseBin.png">Your next refuse collections: Thursday 10 December 2026, Thursday 24 December 2026</p>
  <p><img alt="Recycling bin" src="/images/BlueRecyclingBin_3.png">Your next recycling collections: Thursday 31 December 2026, Thursday 14 January 2027</p>
  <p>No Garden Collections at this Property</p>
  <p><img alt="Food caddy" src="/images/FoodCaddy.png">Your next food collections: Thursday 24 December 2026, Thursday 31 December 2026</p>
  <p>Your Bin Zone is Red</p>`;

describe('Oxford', () => {
  it('parses the address select, skipping placeholders', () => {
    const out = parseOxfordAddresses(OX_SELECT, PC);
    expect(out).toEqual([
      { uprn: '900000011', display: '1 Example Road, Oxford', postcode: PC },
      { uprn: '900000012', display: 'Flat 2, 3 Example & Co Road, Oxford', postcode: PC },
    ]);
  });

  it('parses the per-stream date lines and drops past dates', () => {
    const out = parseOxford(OX_RESULTS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'general', 'green'],
      ['2026-12-24', 'food', 'unknown'],
      ['2026-12-31', 'recycling', 'blue'],
      ['2026-12-31', 'food', 'unknown'],
      ['2027-01-14', 'recycling', 'blue'],
    ]);
  });

  function stubForm() {
    const bodies: FormData[] = [];
    const fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        return new Response(oxForm('t1', '12'), { status: 200, headers: { 'set-cookie': 'PHPSESSID=s1; path=/' } });
      }
      const fd = init?.body as FormData;
      bodies.push(fd);
      if (fd.get('next') === 'Next') {
        return new Response(oxForm('t3', '11', `<h2>Waste and Recycling Next Collection Dates</h2>${OX_RESULTS}`), { status: 200 });
      }
      return new Response(oxForm('t2', '12', OX_SELECT), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return { fetchMock, bodies };
  }

  it('runs the postcode lookup callback', async () => {
    const { bodies } = stubForm();
    const out = await oxfordAdapter.lookupAddresses('zz1 1zz');
    expect(out).toHaveLength(2);
    expect(bodies[0].get('__token')).toBe('t1');
    expect(bodies[0].get(`${OX_Q}_0_0`)).toBe(PC);
    expect(JSON.parse(String(bodies[0].get('callback')))).toMatchObject({ action: 'ic', element: OX_Q });
  });

  it('submits the chosen UPRN and parses the results', async () => {
    freezeClock();
    const { bodies, fetchMock } = stubForm();
    const out = await oxfordAdapter.getCollections({ uprn: '900000012', display: 'x', postcode: PC });
    expect(out).toHaveLength(5);
    expect(bodies[1].get('__token')).toBe('t2');
    expect(bodies[1].get(`${OX_Q}_1_0`)).toBe('900000012');
    const cookies = fetchMock.mock.calls.map(c => (c[1]?.headers as Record<string, string>)?.Cookie);
    expect(cookies.filter(Boolean).every(c => c.includes('PHPSESSID=s1'))).toBe(true);
  });

  it('throws when the address is not offered for the postcode', async () => {
    stubForm();
    await expect(
      oxfordAdapter.getCollections({ uprn: '900000099', display: 'x', postcode: PC }),
    ).rejects.toThrow(/not offered/);
  });

  it('throws when the form page is not served', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>maintenance</html>', { status: 200 })));
    await expect(oxfordAdapter.lookupAddresses(PC)).rejects.toThrow(/did not contain the form/);
  });
});

// ── St Albans ────────────────────────────────────────────────────────────────

const row = (address: string, uprn: number) => ({
  Columns: [
    { Value: address, Name: 'ADDRESS' },
    { Value: 500000, Name: 'EASTING' },
    { Value: 200000, Name: 'NORTHING' },
    { Value: uprn, Name: 'UPRN' },
  ],
});
const SA_SEARCH = {
  d: {
    Name: 'Select your address',
    MoreDataAvailable: false,
    Data: [
      row('1 Example Road St Albans ZZ1 1ZZ', 900000021),
      row('2 Example Road St Albans ZZ1 1ZZ', 900000022),
      row('9 Other Road St Albans ZZ9 9ZZ', 900000029),
    ],
  },
};
const SA_SERVICES = {
  d: [
    { ServiceName: 'Domestic Recycling Collection', ServiceHeaders: [{ TaskType: 'Collect Domestic Recycling', Last: '2026-12-04T07:00:00+00:00', Next: '2026-12-18T07:00:00+00:00', ScheduleDescription: 'Every Friday fortnightly' }] },
    { ServiceName: 'Domestic Food Collection', ServiceHeaders: [{ TaskType: 'Collect Domestic Food', Next: '2026-12-18T07:00:00+00:00', ScheduleDescription: 'Every Friday' }] },
    { ServiceName: 'Domestic Refuse Collection', ServiceHeaders: [{ TaskType: 'Collect Domestic Refuse', Next: '2026-12-29T07:00:00+00:00', ScheduleDescription: 'Every Friday fortnightly' }] },
    { ServiceName: 'Garden Waste Collection', ServiceHeaders: [{ TaskType: 'Collect Garden Waste', Next: '2026-12-01T07:00:00+00:00', ScheduleDescription: 'Every Monday fortnightly' }] },
    { ServiceName: 'Bulky', ServiceHeaders: [{ TaskType: 'Bulky', Next: null }] },
  ],
};

describe('St Albans', () => {
  it('keeps search rows for the requested postcode only', () => {
    const out = parseStAlbansAddresses(SA_SEARCH, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000021', '900000022']);
    expect(out[0].display).toBe('1 Example Road St Albans ZZ1 1ZZ');
  });

  it('maps Veolia services to upcoming collections', () => {
    const out = parseServices(SA_SERVICES, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-18', 'recycling', 'black', 'fortnightly'],
      ['2026-12-18', 'food', 'unknown', 'weekly'],
      ['2026-12-29', 'general', 'brown', 'fortnightly'],
    ]);
  });

  it('posts the search and services requests as JSON', async () => {
    freezeClock();
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      if (url.endsWith('/GetMoreResults')) return new Response(JSON.stringify(SA_SEARCH), { status: 200 });
      return new Response(JSON.stringify(SA_SERVICES), { status: 200 });
    }));
    const addresses = await stAlbansAdapter.lookupAddresses('zz11zz');
    expect(addresses).toHaveLength(2);
    expect(calls[0].body).toMatchObject({ searchId: 4, filter: 'ZZ11ZZ', startIndex: 0 });
    const out = await stAlbansAdapter.getCollections(addresses[1]);
    expect(out).toHaveLength(3);
    expect(calls[1].url).toBe('https://gis.stalbans.gov.uk/NoticeBoard9/VeoliaProxy.NoticeBoard.asmx/GetServicesByUprnAndNoticeBoard');
    expect(calls[1].body).toEqual({ uprn: '900000022', noticeBoard: 'default' });
  });

  it('returns [] when the search finds nothing and throws on HTTP errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ d: { Data: [], MoreDataAvailable: false } }), { status: 200 })));
    await expect(stAlbansAdapter.lookupAddresses(PC)).resolves.toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Blocked</html>', { status: 404 })));
    await expect(
      stAlbansAdapter.getCollections({ uprn: '900000021', display: 'x', postcode: PC }),
    ).rejects.toThrow(/HTTP 404/);
  });
});
