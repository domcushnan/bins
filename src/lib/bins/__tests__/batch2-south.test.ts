// Synthetic tests for the Dorset and BCP adapters. fetch is faked; nothing
// leaves the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dorsetAdapter,
  parsePageContext,
  rowsToAddresses,
  servicesToCollections,
} from '../adapters/dorset';
import {
  bournemouthChristchurchPooleAdapter,
  containersToCollections,
  filterSuggestions,
  parsePortalConfig,
} from '../adapters/bournemouth-christchurch-poole';
import {
  addressResponseToAddresses,
  monthsToFetch,
  parseCollectionList,
  upcomingOnly,
  wiltshireAdapter,
} from '../adapters/wiltshire';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function url(input: unknown): string {
  return input instanceof Request ? input.url : String(input);
}

// ── Dorset ───────────────────────────────────────────────────────────────────

const DORSET_PAGE =
  `<html><script>Liferay.ThemeDisplay = { getCompanyId: function() {\n return '12345';\n } };` +
  ` Liferay.authToken = 'tok999';</script></html>`;

const DORSET_ROWS = [
  { UPRN: '900000001', fullAddress: '1 Example Lane, Testville, ZZ1 1ZZ', postcode: PC, current: true },
  { UPRN: '900000002', addressLine1: '2 Example Lane', city: 'Testville', postcode: PC, current: true },
  { UPRN: '900000003', fullAddress: 'Old record', postcode: PC, current: false },
  { UPRN: '900000001', fullAddress: 'duplicate', postcode: PC, current: true },
];

function dorsetService(date: string | null, frequency = 'Fortnightly') {
  return { serviceCode: 'x', values: date ? [{ dateNextVisit: date, frequency, dayOfWeek: 'Tuesday' }] : [] };
}

describe('Dorset parsing', () => {
  it('reads the company id and auth token from the page', () => {
    expect(parsePageContext(DORSET_PAGE, 'a=b')).toEqual({ companyId: '12345', authToken: 'tok999', cookies: 'a=b' });
    expect(() => parsePageContext('<html></html>', '')).toThrow(/session details/);
  });

  it('keeps current, de-duplicated addresses', () => {
    const out = rowsToAddresses(DORSET_ROWS, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(out[1].display).toBe('2 Example Lane, Testville');
  });

  it('drops past dates and maps each stream', () => {
    const streams = [
      { service: 'refuseday', bin_type: 'general' as const, colour: 'black', label: 'Rubbish' },
      { service: 'foodwasteday', bin_type: 'food' as const, colour: 'brown', label: 'Food waste' },
      { service: 'gardenwasteday', bin_type: 'garden' as const, colour: 'brown', label: 'Garden waste' },
    ];
    const out = servicesToCollections(
      [
        { stream: streams[0], data: dorsetService('2026-12-22') },
        { stream: streams[1], data: dorsetService('2026-12-10', 'Weekly') },
        { stream: streams[2], data: null },
      ],
      NOW,
    );
    expect(out).toEqual([
      { bin_type: 'general', date: '2026-12-22', colour: 'black', frequency: 'fortnightly', notes: 'Rubbish' },
    ]);
  });
});

describe('dorsetAdapter', () => {
  it('looks up addresses with the page session', async () => {
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const u = url(input);
      if (u.endsWith('/my-local-information')) {
        return new Response(DORSET_PAGE, { status: 200, headers: { 'set-cookie': 'JSESSIONID=abc; Path=/' } });
      }
      if (u.includes('search-address-by-postcode')) {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('companyId')).toBe('12345');
        expect(body.get('p_auth')).toBe('tok999');
        expect(body.get('postcode')).toBe(PC);
        expect((init?.headers as Record<string, string>).Cookie).toContain('JSESSIONID=abc');
        return new Response(JSON.stringify(DORSET_ROWS), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await dorsetAdapter.lookupAddresses('zz1 1zz');
    expect(out).toHaveLength(2);
  });

  it('throws on a service error object instead of returning no addresses', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) =>
      url(input).endsWith('/my-local-information')
        ? new Response(DORSET_PAGE, { status: 200 })
        : new Response(JSON.stringify({ exception: 'boom' }), { status: 200 }),
    ));
    await expect(dorsetAdapter.lookupAddresses(PC)).rejects.toThrow(/unexpected address response/);
  });

  it('collects every stream for a UPRN', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const dates: Record<string, string | null> = {
      refuseday: '2026-12-22',
      recyclingday: '2026-12-29',
      foodwasteday: '2026-12-22',
      gardenwasteday: null,
    };
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const m = /services\/(\w+)\/(\d+)$/.exec(url(input));
      if (!m) return new Response('no', { status: 500 });
      expect(m[2]).toBe('900000001');
      return new Response(JSON.stringify(dorsetService(dates[m[1]], m[1] === 'foodwasteday' ? 'Weekly' : 'Fortnightly')), { status: 200 });
    }));
    const out = await dorsetAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out.map(c => [c.date, c.bin_type, c.frequency])).toEqual([
      ['2026-12-22', 'general', 'fortnightly'],
      ['2026-12-22', 'food', 'weekly'],
      ['2026-12-29', 'recycling', 'fortnightly'],
    ]);
  });

  it('throws when the geo API fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(dorsetAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC })).rejects.toThrow(/HTTP 503/);
  });
});

// ── BCP ──────────────────────────────────────────────────────────────────────

const GAZ = 'https://gazetteer.example.test/statmap/bcp_gazetteer/';
const FLOW = 'https://flow.example.test/workflows/abc/invoke?api-version=1&sig=SIG';
const BCP_PAGE = `<html><script>
var serviceEndpointLLPG = isInArea ? "${GAZ}" : "https://gazetteer.example.test/statmap/abp_gazetteer/";
var apimKey = "?token=fake123";
async function fetchBinCollectionData(uprnValue) {
  const response = await fetch("${FLOW}", {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uprn: uprnValue })
  });
}
</script></html>`;

const SUGGEST = {
  items: [
    { id: 11, address: '1, EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ' },
    { id: 12, address: '2, EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ' },
    { id: 13, address: '3, OTHER ROAD, TESTTOWN, ZZ1 1ZY' },
  ],
  count: 3,
};

const DETAILS: Record<string, object> = {
  '11': { UPRN: '900000011', POSTCODE: PC, GEO_SINGLE_ADDRESS_LABEL: '1, EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ' },
  '12': { UPRN: '900000012', POSTCODE: PC, GEO_SINGLE_ADDRESS_LABEL: '2, EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ' },
};

const CONTAINERS = {
  data: [
    {
      wasteContainerUsageTypeDescription: 'Rubbish',
      wasteContainerDescription: '140 Litre Refuse ( x1 )',
      scheduleDateRange: ['2026-12-22', '2027-01-06'],
    },
    {
      wasteContainerUsageTypeDescription: 'Recycling',
      wasteContainerDescription: '240 Litre Recycling ( x1 )',
      scheduleDateRange: ['2026-12-15', '2026-12-30'],
    },
    {
      wasteContainerUsageTypeDescription: 'Garden Waste',
      wasteContainerDescription: '240 Litre Garden ( x0 )',
      scheduleDateRange: ['2027-01-27'],
    },
    {
      wasteContainerUsageTypeDescription: 'Food Waste',
      wasteContainerDescription: '23 Litre Food ( x1 )',
      scheduleDateRange: ['2026-12-22', '2026-12-29'],
    },
  ],
};

describe('BCP parsing', () => {
  it('reads the gazetteer, token and flow URL from the portal page', () => {
    expect(parsePortalConfig(BCP_PAGE)).toEqual({ gazetteerBase: GAZ, token: 'fake123', flowUrl: FLOW });
    expect(() => parsePortalConfig('<html></html>')).toThrow(/layout has changed/);
  });

  it('keeps suggestions for the searched postcode only', () => {
    expect(filterSuggestions(SUGGEST.items, 'zz11zz').map(i => i.id)).toEqual([11, 12]);
  });

  it('drops past dates and containers that are not at the property', () => {
    const out = containersToCollections(CONTAINERS.data, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'general', 'black'],
      ['2026-12-22', 'food', 'brown'],
      ['2026-12-29', 'food', 'brown'],
      ['2026-12-30', 'recycling', 'blue'],
      ['2027-01-06', 'general', 'black'],
    ]);
    expect(out.find(c => c.bin_type === 'food')?.frequency).toBe('weekly');
  });
});

describe('bournemouthChristchurchPooleAdapter', () => {
  function stubBcp(flowStatus = 200) {
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const u = url(input);
      if (u.startsWith('https://bcpportal.bcpcouncil.gov.uk/')) return new Response(BCP_PAGE, { status: 200 });
      if (u.startsWith(`${GAZ}suggest?`)) {
        const qs = new URL(u).searchParams;
        expect(qs.get('token')).toBe('fake123');
        expect(qs.get('searchedTerm')).toBe(PC);
        return new Response(JSON.stringify(SUGGEST), { status: 200 });
      }
      if (u.startsWith(GAZ)) {
        const id = new URL(u).pathname.split('/').pop() ?? '';
        return new Response(JSON.stringify(DETAILS[id] ?? {}), { status: 200 });
      }
      if (u === FLOW) {
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({ uprn: '900000012' });
        return new Response(JSON.stringify(CONTAINERS), { status: flowStatus });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('looks up addresses through the gazetteer', async () => {
    stubBcp();
    const out = await bournemouthChristchurchPooleAdapter.lookupAddresses('zz1 1zz');
    expect(out.map(a => a.uprn)).toEqual(['900000011', '900000012']);
    expect(out[0].postcode).toBe(PC);
  });

  it('returns upcoming collections from the flow', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    stubBcp();
    const out = await bournemouthChristchurchPooleAdapter.getCollections({ uprn: '900000012', display: 'x', postcode: PC });
    expect(out).toHaveLength(5);
    expect(out[0]).toMatchObject({ date: '2026-12-22', bin_type: 'general' });
  });

  it('throws when the flow fails', async () => {
    stubBcp(502);
    await expect(
      bournemouthChristchurchPooleAdapter.getCollections({ uprn: '900000012', display: 'x', postcode: PC }),
    ).rejects.toThrow(/HTTP 502/);
  });

  it('throws when the portal is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(bournemouthChristchurchPooleAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});

// ── Wiltshire ────────────────────────────────────────────────────────────────

function wiltshireCard(day: number, monthYear: string, items: Array<[string, string]>): string {
  return `<div class="card h-100"><div class="card-header"><h4>
    <span class="card-collection-day">Monday </span>
    <span class="card-collection-date">${day} </span>
    <span class="card-collection-month">${monthYear}</span></h4></div>
    <div class="card-body"><ul>${items.map(([code, text]) => `<li class="collection-type-${code}">${text}</li>`).join('')}</ul></div></div>`;
}

const WILTS_DEC = `<h2>Collection dates</h2><div class="results-container">` +
  wiltshireCard(10, 'December 2026', [['RES', 'Household waste']]) +
  wiltshireCard(18, 'December 2026', [['POD', 'Mixed dry recycling (blue lidded bin) and glass (black box or basket)']]) +
  wiltshireCard(22, 'December 2026', [['RES', 'Household waste'], ['GW', 'Chargeable garden waste']]) +
  `</div>`;
const WILTS_JAN = `<h2>Collection dates</h2><div class="results-container">` +
  wiltshireCard(4, 'January 2027', [['POD', 'Mixed dry recycling (blue lidded bin) and glass (black box or basket)']]) +
  `</div>`;

const WILTS_ADDRESSES = {
  IsSuccess: true,
  Message: 'OK',
  Model: {
    PostcodeAddresses: [
      { UPRN: '900000021', Address: '1 Example Close, Testbury', Postcode: PC },
      { UPRN: '900000022', Address: '2 Example Close, Testbury', Postcode: PC },
      { UPRN: '900000021', Address: 'duplicate', Postcode: PC },
    ],
  },
};

describe('Wiltshire parsing', () => {
  it('picks this month and next, rolling over the year', () => {
    expect(monthsToFetch(NOW)).toEqual([{ month: 12, year: 2026 }, { month: 1, year: 2027 }]);
  });

  it('maps the address list and treats "no address found" as empty', () => {
    expect(addressResponseToAddresses(WILTS_ADDRESSES, PC).map(a => a.uprn)).toEqual(['900000021', '900000022']);
    expect(addressResponseToAddresses({ IsSuccess: false, Message: 'No address found for this postcode.' }, PC)).toEqual([]);
    expect(() => addressResponseToAddresses({ IsSuccess: false, Message: 'Service error' }, PC)).toThrow(/failed/);
  });

  it('parses collection cards and drops past dates', () => {
    const out = upcomingOnly([...parseCollectionList(WILTS_DEC), ...parseCollectionList(WILTS_JAN)], NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'recycling', 'blue'],
      ['2026-12-22', 'general', 'black'],
      ['2026-12-22', 'garden', 'green'],
      ['2027-01-04', 'recycling', 'blue'],
    ]);
  });

  it('throws on an unexpected page', () => {
    expect(() => parseCollectionList('<html>error</html>')).toThrow(/unexpected/);
  });
});

describe('wiltshireAdapter', () => {
  it('looks up addresses and fetches two months of collections', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const u = url(input);
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('Postcode')).toBe(PC);
      if (u.endsWith('/addresslist')) return new Response(JSON.stringify(WILTS_ADDRESSES), { status: 200 });
      if (u.endsWith('/collectionlist')) {
        expect(body.get('Uprn')).toBe('900000022');
        return new Response(body.get('Month') === '12' ? WILTS_DEC : WILTS_JAN, { status: 200 });
      }
      return new Response('no', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await wiltshireAdapter.lookupAddresses('zz1 1zz')).toHaveLength(2);
    const out = await wiltshireAdapter.getCollections({ uprn: '900000022', display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 500 })));
    await expect(wiltshireAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });
});
