// Synthetic tests for South Cambridgeshire, Huntingdonshire, East Hertfordshire
// and Dacorum. fetch is faked; nothing leaves the process. Postcodes, UPRNs
// and addresses are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { southCambridgeshireAdapter } from '../adapters/south-cambridgeshire';
import { huntingdonshireAdapter, parseHuntingdonshireCollections } from '../adapters/huntingdonshire';
import {
  eastHertfordshireAdapter,
  parseEastHertsAddresses,
  parseEastHertsCollections,
} from '../adapters/east-hertfordshire';
import {
  dacorumAdapter,
  hiddenFields,
  parseAddressOptions,
  parseDacorumSchedule,
} from '../adapters/dacorum';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

// ── South Cambridgeshire ────────────────────────────────────────────────────

describe('southCambridgeshireAdapter', () => {
  const ADDRESSES = [
    { id: '100000001', houseNumber: '1', street: 'EXAMPLE ROAD', town: 'TESTVILLE', postCode: PC },
    { id: 'not-a-uprn', houseNumber: '2', street: 'EXAMPLE ROAD', town: 'TESTVILLE', postCode: PC },
  ];
  const COLLECTIONS = {
    collections: [
      { date: '2026-12-10T00:00:00Z', roundTypes: ['DOMESTIC'] },
      { date: '2026-12-18T00:00:00Z', roundTypes: ['RECYCLE', 'FOOD'] },
      { date: '2026-12-24T00:00:00Z', roundTypes: ['DOMESTIC', 'ORGANIC', 'FOOD'] },
    ],
    showFoodWasteCollectionsFrom: null,
  };

  it('looks up addresses and maps rows', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      expect(String(input)).toContain('/wastecalendar/address/search/?postCode=ZZ11ZZ');
      return json(ADDRESSES);
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await southCambridgeshireAdapter.lookupAddresses('zz1 1zz');
    expect(out).toEqual([{ uprn: '100000001', display: '1 Example Road, Testville', postcode: PC }]);
  });

  it('treats an empty 400 as no addresses but throws on server errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json([], 400)));
    expect(await southCambridgeshireAdapter.lookupAddresses(PC)).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => json({ message: 'boom' }, 500)));
    await expect(southCambridgeshireAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });

  it('returns upcoming collections only', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      expect(String(input)).toContain('/collection/search/100000001/');
      return json(COLLECTIONS);
    }));
    const out = await southCambridgeshireAdapter.getCollections({ uprn: '100000001', display: 'x', postcode: PC });
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'recycling', 'blue'],
      ['2026-12-18', 'food', 'unknown'],
      ['2026-12-24', 'general', 'black'],
      ['2026-12-24', 'garden', 'green'],
      ['2026-12-24', 'food', 'unknown'],
    ]);
  });
});

// ── Huntingdonshire ─────────────────────────────────────────────────────────

describe('Huntingdonshire', () => {
  const BODY = {
    collections: [
      { date: '2026-12-16T00:00:00Z', roundTypes: ['Recycling', 'Food'] },
      { date: '2026-12-22T00:00:00Z', roundTypes: ['Refuse', 'Food'], slippedCollection: true },
      { date: '2026-12-30T00:00:00Z', roundTypes: ['Recycling', 'Garden', 'Food'] },
      { date: '2027-01-06T00:00:00Z', roundTypes: ['Mystery'] },
    ],
  };

  it('maps round names to bins and drops past dates', () => {
    const out = parseHuntingdonshireCollections(BODY, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-22', 'general', 'black', 'fortnightly'],
      ['2026-12-22', 'food', 'grey', 'weekly'],
      ['2026-12-30', 'recycling', 'blue', 'fortnightly'],
      ['2026-12-30', 'garden', 'green', 'fortnightly'],
      ['2026-12-30', 'food', 'grey', 'weekly'],
      ['2027-01-06', 'other', 'unknown', 'unknown'],
    ]);
  });

  it('sends the HDC authority on both requests', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/address/search/')) {
        return json([{ id: 100000002, houseNumber: '3', street: 'SAMPLE STREET', town: 'NOWHERE', postCode: PC }]);
      }
      return json(BODY);
    }));
    const [addr] = await huntingdonshireAdapter.lookupAddresses(PC);
    expect(addr).toEqual({ uprn: '100000002', display: '3 Sample Street, Nowhere', postcode: PC });
    const out = await huntingdonshireAdapter.getCollections(addr);
    expect(out).toHaveLength(6);
    expect(urls.every(u => new URL(u).searchParams.get('authority') === 'HDC')).toBe(true);
  });

  it('throws on an unexpected collections body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ nope: true })));
    await expect(
      huntingdonshireAdapter.getCollections({ uprn: '100000002', display: 'x', postcode: PC }),
    ).rejects.toThrow(/unexpected collections/);
  });
});

// ── East Hertfordshire ──────────────────────────────────────────────────────

describe('East Hertfordshire', () => {
  const ADDRESS_LOOKUP = {
    integration: {
      transformed: {
        rows_data: {
          '100000003': { display: '5 Fake Lane, Imaginary Town', uprn: '100000003' },
          '100000004': { display: '7 Fake Lane, Imaginary Town', uprn: '100000004' },
        },
      },
    },
  };
  const SCHEDULE = {
    integration: {
      transformed: {
        rows_data: {
          '0': {
            RefuseServiceName: '\n   Refuse (Purple)\n  ',
            RefuseNextDate: 'Wednesday 23rd December',
            RecyclingServiceName: 'Mixed Recycling (Black)',
            RecyclingNextDate: 'Saturday 2nd January',
            PaperServiceName: 'Cardboard and Paper (Blue)',
            PaperNextDate: 'Wednesday 16th December',
            GWServiceName: '',
            GWNextDate: '',
            FoodServiceName: 'Food Waste (Caddy)',
            FoodNextDate: 'Wednesday 23rd December',
          },
        },
      },
    },
  };

  it('parses addresses', () => {
    expect(parseEastHertsAddresses(ADDRESS_LOOKUP, PC).map(a => a.uprn)).toEqual(['100000003', '100000004']);
    expect(parseEastHertsAddresses({ integration: { transformed: { rows_data: [] } } }, PC)).toEqual([]);
  });

  it('parses next dates per stream, inferring the year and dropping past dates', () => {
    const out = parseEastHertsCollections(SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'general', 'purple'],
      ['2026-12-23', 'food', 'unknown'],
      ['2027-01-02', 'recycling', 'black'],
    ]);
    expect(out[0].notes).toBe('Refuse (Purple)');
  });

  it('runs the session and lookups, forwarding the session cookies', async () => {
    const calls: Array<{ url: string; cookie: string | null; body?: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, cookie: headers.get('cookie'), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes('/authapi/isauthenticated')) {
        const h = new Headers({ 'content-type': 'application/json' });
        h.append('set-cookie', 'PHPSESSID=abc; path=/; HttpOnly');
        h.append('set-cookie', 'AWSALB=xyz; Expires=Thu, 24 Dec 2026 00:00:00 GMT; Path=/');
        return new Response(JSON.stringify({ 'auth-session': 'sid123' }), { status: 200, headers: h });
      }
      if (url.includes('id=ffd7cff10d464')) return json(ADDRESS_LOOKUP);
      if (url.includes('id=6accfd6441228')) return json(SCHEDULE);
      return json({}, 404);
    }));
    const addrs = await eastHertfordshireAdapter.lookupAddresses('zz11zz');
    expect(addrs).toHaveLength(2);
    expect(addrs[0].postcode).toBe('ZZ11ZZ');
    const out = await eastHertfordshireAdapter.getCollections(addrs[0]);
    expect(out).toHaveLength(3);

    const lookups = calls.filter(c => c.url.includes('/apibroker/runLookup'));
    expect(lookups).toHaveLength(2);
    for (const c of lookups) {
      expect(new URL(c.url).searchParams.get('sid')).toBe('sid123');
      expect(c.cookie).toBe('PHPSESSID=abc; AWSALB=xyz');
    }
    expect(lookups[0].body).toEqual({ formValues: { 'Collection Days': { postcode_search: { value: 'ZZ11ZZ' } } } });
    expect(lookups[1].body).toEqual({
      formValues: { 'Collection Days': { addressUPRN: { value: '100000003' }, inputUPRN: { value: '100000003' } } },
    });
  });

  it('throws when the broker rejects the lookup', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      if (String(input).includes('/authapi/')) return json({ 'auth-session': 'sid123' });
      return json({ result: 'logout' }, 403);
    }));
    await expect(eastHertfordshireAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 403/);
  });
});

// ── Dacorum ─────────────────────────────────────────────────────────────────

describe('Dacorum', () => {
  const HIDDEN =
    '<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="vs&amp;1" />' +
    '<input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="ev1" />';
  const START = `<html><form>${HIDDEN}<input name="ctl00$MainContent$txtBxPCode" type="text" /></form></html>`;
  const OPT1 = `1 Pretend Road Testtown ${PC} ;100000005`;
  const OPT2 = `Flat 2, O&#39;Dummy House Testtown ${PC} ;100000006`;
  const SEARCH =
    `<html><form>${HIDDEN}<input name="ctl00$MainContent$txtBxPCode" type="text" value="${PC}" />` +
    `<select name="ctl00$MainContent$lstBxAddrList" id="lst">` +
    `<option value="${OPT1}">1 Pretend Road Testtown ${PC}</option>` +
    `<option value="${OPT2}">Flat 2, O&#39;Dummy House Testtown ${PC}</option>` +
    `</select></form></html>`;
  const block = (label: string, date: string) =>
    `<div style=" margin:5px;"><div><strong>${label}</strong></div><div style="display:table;">` +
    `<div style="display:table-row;"><div style="display:table-cell;">Next collection on: </div>` +
    `<div style="display:table-cell;">${date}</div></div></div></div><hr/>`;
  const SCHEDULE =
    `<html><p><strong>Warning:</strong> something</p>${HIDDEN}` +
    `<input name="ctl00$MainContent$txtBxPCode" type="text" value="${PC}" />` +
    `<span>Your usual collection day is <strong>Tuesday</strong></span>` +
    block('Blue bin and kerbside caddy', 'Tue, 15 Dec 2026') +
    block('Blue bin and kerbside caddy', 'Tue, 22 Dec 2026') +
    block('Blue bin and kerbside caddy', 'Tue, 22 Dec 2026') +
    block('Grey bin and kerbside caddy', 'Thu, 31 Dec 2026') +
    block('Green bin', 'Mon, 4 Jan 2027') +
    `</html>`;

  it('reads hidden fields and address options', () => {
    expect(hiddenFields(START)).toEqual({ __VIEWSTATE: 'vs&1', __EVENTVALIDATION: 'ev1' });
    const opts = parseAddressOptions(SEARCH);
    expect(opts.map(o => o.uprn)).toEqual(['100000005', '100000006']);
    expect(opts[1].value).toBe(`Flat 2, O'Dummy House Testtown ${PC} ;100000006`);
    expect(opts[1].display).toBe(`Flat 2, O'Dummy House Testtown ${PC}`);
  });

  it('parses the schedule, splitting kerbside caddies into food', () => {
    const out = parseDacorumSchedule(SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'recycling', 'blue'],
      ['2026-12-22', 'food', 'unknown'],
      ['2026-12-31', 'general', 'grey'],
      ['2026-12-31', 'food', 'unknown'],
      ['2027-01-04', 'garden', 'green'],
    ]);
  });

  it('runs the postback flow with the matching option', async () => {
    const posts: URLSearchParams[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: string | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        return new Response(START, { status: 200, headers: { 'set-cookie': 'ASP.NET_SessionId=s1; path=/' } });
      }
      const body = new URLSearchParams(String(init?.body));
      posts.push(body);
      expect(new Headers(init?.headers).get('cookie')).toBe('ASP.NET_SessionId=s1');
      expect(body.get('__VIEWSTATE')).toBe('vs&1');
      return new Response(body.has('ctl00$MainContent$btnGetSchedules') ? SCHEDULE : SEARCH, { status: 200 });
    }));
    const addrs = await dacorumAdapter.lookupAddresses(PC);
    expect(addrs.map(a => a.uprn)).toEqual(['100000005', '100000006']);
    const out = await dacorumAdapter.getCollections(addrs[1]);
    expect(out).toHaveLength(5);
    const last = posts[posts.length - 1];
    expect(last.get('ctl00$MainContent$lstBxAddrList')).toBe(`Flat 2, O'Dummy House Testtown ${PC} ;100000006`);
  });

  it('returns [] for no schedule and throws on an unexpected page', async () => {
    const noSchedule = `<html>${HIDDEN}<strong>No schedule available for this address.</strong></html>`;
    let schedulePage = noSchedule;
    vi.stubGlobal('fetch', vi.fn(async (_input: string | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return new Response(START, { status: 200 });
      const body = new URLSearchParams(String(init?.body));
      return new Response(body.has('ctl00$MainContent$btnGetSchedules') ? schedulePage : SEARCH, { status: 200 });
    }));
    const addr = { uprn: '100000005', display: 'x', postcode: PC };
    expect(await dacorumAdapter.getCollections(addr)).toEqual([]);
    schedulePage = '<html>Service unavailable</html>';
    await expect(dacorumAdapter.getCollections(addr)).rejects.toThrow(/unexpected schedule page/);
    await expect(dacorumAdapter.getCollections({ ...addr, uprn: '999999999' })).rejects.toThrow(/address not found/);
  });
});
