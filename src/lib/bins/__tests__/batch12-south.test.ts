// Synthetic tests for the batch 12 south adapters (Mid Devon, Three Rivers,
// Epsom and Ewell, Surrey Heath). fetch is faked; nothing leaves the process.
// Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  midDevonAdapter,
  parseMidDevonAddresses,
  parseMidDevonDate,
  parseMidDevonStream,
} from '../adapters/mid-devon';
import { parseThreeRiversAddresses, parseThreeRiversJobs, threeRiversAdapter } from '../adapters/three-rivers';
import { epsomDates, epsomAndEwellAdapter } from '../adapters/epsom-and-ewell';
import { aesDecrypt, aesEncrypt } from '../adapters/_itouchvision';
import {
  parseSurreyHeathAddresses,
  parseSurreyHeathCollections,
  searchTemplateFromConfig,
  surreyHeathAdapter,
} from '../adapters/surrey-heath';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T12:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const lookupBody = (rows: Record<string, unknown>[], error = '') => ({
  integration: { transformed: { error, rows_data: Object.fromEntries(rows.map((r, i) => [String(i), r])) } },
});
const lookup = (rows: Record<string, unknown>[], error = '') => json(lookupBody(rows, error));

/** Fake fetch that routes each call by a substring of its URL. */
function route(handler: (url: string, init?: RequestInit) => Response) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      calls.push(String(url));
      return handler(String(url), init);
    }),
  );
  return calls;
}

const lookupId = (url: string) => new URL(url).searchParams.get('id') ?? '';
const bodyValues = (init?: RequestInit) =>
  (JSON.parse(String(init?.body ?? '{}')) as { formValues: Record<string, Record<string, { value: string }>> })
    .formValues;

// ── Mid Devon ────────────────────────────────────────────────────────────────

describe('Mid Devon', () => {
  it('parses its short dates', () => {
    expect(parseMidDevonDate('24-Dec-26')).toBe('2026-12-24');
    expect(parseMidDevonDate('4-Jan-2027')).toBe('2027-01-04');
    expect(parseMidDevonDate('soon')).toBeNull();
  });

  it('parses address rows', () => {
    const body = lookupBody([
      { display: '1 Example Road', uprn: '900000001', postcode: PC },
      { display: '1 Example Road', uprn: '900000001', postcode: PC },
      { display: '', uprn: '900000002' },
    ]);
    expect(parseMidDevonAddresses(body, PC)).toEqual([{ uprn: '900000001', display: '1 Example Road', postcode: PC }]);
  });

  it('keeps the food caddy explicitly included on a combined garden day',()=>{
    const body=lookupBody([{display:'04-Jan-27',CollectionItems:'Blue Food Caddy and Chargeable Garden Waste'}]);
    const events=parseMidDevonStream(body,{bin_type:'garden',colour:'brown'},NOW);
    expect(events.map(c=>c.bin_type)).toEqual(['food','garden']);
  });

  it('drops past dates from a stream', () => {
    const body = lookupBody([
      { display: '17-Dec-26', CollectionItems: 'Old' },
      { display: '04-Jan-27', CollectionItems: 'Recycling Boxes', Collection_Notes: 'Moved for the bank holiday' },
    ]);
    const out = parseMidDevonStream(body, { bin_type: 'recycling', colour: 'unknown' }, NOW);
    expect(out).toEqual([
      {
        bin_type: 'recycling',
        date: '2027-01-04',
        colour: 'unknown',
        frequency: 'unknown',
        dateSource: 'council',
        notes: 'Recycling Boxes - Moved for the bank holiday',
      },
    ]);
  });

  it('looks up addresses and every stream with the same session', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const seen: string[] = [];
    route((url, init) => {
      if (url.includes('/authapi/isauthenticated')) return json({ 'auth-session': 'fake-sid' });
      const id = lookupId(url);
      seen.push(id);
      if (id === '64c24c3e7f5bb') {
        expect(bodyValues(init)['Your Address'].postcode_search.value).toBe(PC);
        return lookup([{ display: '2 Example Road', uprn: '900000002', postcode: PC }]);
      }
      expect(bodyValues(init)['Your Address'].uprn.value).toBe('900000002');
      if (id === '6423144f50ec0') return lookup([{ display: '24-Dec-26', CollectionItems: 'Residual (Black Sack) Waste' }]);
      if (id === '645e13a01dba1') return lookup([{ display: '24-Dec-26', CollectionItems: 'Food Caddy' }]);
      return lookup([]);
    });
    const addrs = await midDevonAdapter.lookupAddresses('zz1 1zz');
    expect(addrs).toEqual([{ uprn: '900000002', display: '2 Example Road', postcode: PC }]);
    const out = await midDevonAdapter.getCollections(addrs[0]);
    expect(out.map(c => `${c.date}:${c.bin_type}`)).toEqual(['2026-12-24:food', '2026-12-24:general']);
    expect(seen).toHaveLength(9);
  });

  it('returns [] when the postcode has no addresses', async () => {
    route(url => (url.includes('isauthenticated') ? json({ 'auth-session': 'fake-sid' }) : lookup([])));
    await expect(midDevonAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    route(url =>
      url.includes('isauthenticated') ? json({ 'auth-session': 'fake-sid' }) : new Response('denied', { status: 403 }),
    );
    await expect(midDevonAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws when a stream lookup reports an integration error', async () => {
    route(url =>
      url.includes('isauthenticated') ? json({ 'auth-session': 'fake-sid' }) : lookup([], 'backend down'),
    );
    await expect(midDevonAdapter.getCollections({ uprn: '900000002', display: 'x', postcode: PC })).rejects.toThrow();
  });
});

// ── Three Rivers ─────────────────────────────────────────────────────────────

describe('Three Rivers', () => {
  it('parses address rows', () => {
    const body = lookupBody([{ display: '3 Example Close', uprn: '900000003', postcode: PC }, { uprn: 'abc' }]);
    expect(parseThreeRiversAddresses(body, PC)).toEqual([{ uprn: '900000003', display: '3 Example Close', postcode: PC }]);
  });

  it('parses job rows, dropping past dates', () => {
    const body = lookupBody([
      { ID: '1', JobName: '140 REFUSE', Date: '17-12-2026' },
      { ID: '2', JobName: '240 RECYCLING', Date: '22-12-2026' },
      { ID: '3', JobName: 'FOOD POD', Date: '22-12-2026' },
      { ID: '4', JobName: '140 REFUSE', Date: '30-12-2026 00:00:00' },
    ]);
    const out = parseThreeRiversJobs(body, NOW);
    expect(out.map(c => `${c.date}:${c.bin_type}:${c.notes}`)).toEqual([
      '2026-12-22:food:Food pod',
      '2026-12-22:recycling:Recycling (240L)',
      '2026-12-30:general:Refuse (140L)',
    ]);
  });

  it('fetches a token and then the calendar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    route((url, init) => {
      if (url.includes('isauthenticated')) return json({ 'auth-session': 'fake-sid' });
      const id = lookupId(url);
      if (id === '569502c503341') return lookup([{ display: '4 Example Close', uprn: '900000004', postcode: PC }]);
      if (id === '58986058d4be0') return lookup([{ token: 'fake-token' }]);
      if (id === '58ac332f9e831') {
        const v = bodyValues(init)['Your collection dates'];
        expect(v.token.value).toBe('fake-token');
        expect(v.UPRN.value).toBe('900000004');
        expect(v.todaysdate.value).toBe('2026-12-18T00:00:00');
        expect(v.twoweeks.value).toBe('2027-01-01T00:00:00');
        return lookup([{ JobName: '140 REFUSE', Date: '22-12-2026' }]);
      }
      throw new Error('unexpected fetch');
    });
    const addrs = await threeRiversAdapter.lookupAddresses(PC);
    expect(addrs).toHaveLength(1);
    const out = await threeRiversAdapter.getCollections(addrs[0]);
    expect(out).toEqual([
      { dateSource: 'council', bin_type: 'general', date: '2026-12-22', colour: 'unknown', frequency: 'unknown', notes: 'Refuse (140L)' },
    ]);
  });

  it('throws when no token comes back', async () => {
    route(url => (url.includes('isauthenticated') ? json({ 'auth-session': 'fake-sid' }) : lookup([])));
    await expect(threeRiversAdapter.getCollections({ uprn: '900000004', display: 'x', postcode: PC })).rejects.toThrow(
      /unavailable/,
    );
  });

  it('rejects a 403 on the address lookup', async () => {
    route(url =>
      url.includes('isauthenticated') ? json({ 'auth-session': 'fake-sid' }) : new Response('denied', { status: 403 }),
    );
    await expect(threeRiversAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Epsom and Ewell ──────────────────────────────────────────────────────────

describe('Epsom and Ewell', () => {
  it('keeps already moved dates and shifts closed Fridays once', () => {
    const rows = ['2026-12-23','2026-12-31','2027-01-01'].map(date=>({
      date,bin_type:'general',frequency:'weekly',colour:'unknown',
    } as const));
    const result=epsomDates(rows);
    expect(result.map(c=>c.date)).toEqual(['2026-12-23','2026-12-31','2027-01-02']);
    expect(epsomDates(result)).toEqual(result);
  });
  const header = (init?: RequestInit) =>
    aesDecrypt(String((init?.headers as Record<string, string>).P_PARAMETER)) as Record<string, unknown>;

  it('sends its client ids and types paired streams', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    route((url, init) => {
      const p = header(init);
      expect(p.P_CLIENT_ID).toBe(138);
      expect(p.P_COUNCIL_ID).toBe(140);
      if (url.endsWith('/address')) {
        return new Response(aesEncrypt({ ADDRESS: [{ UPRN: 900000005, FULL_ADDRESS: '5 Example Way' }] }));
      }
      return new Response(
        aesEncrypt({
          collectionDay: [
            { binType: 'Refuse and Glass', binColor: '#418246', collectionDay: '17-12-2026', followingDay: '24-12-2026' },
            { binType: 'Recycling and Food', binColor: '#418246', collectionDay: '24-12-2026', followingDay: '31-12-2026' },
            { binType: 'Communal DMRFood', binColor: '#418246', collectionDay: '24-12-2026', followingDay: '31-12-2026' },
            { binType: 'Garden', binColor: '#418246', collectionDay: '24-12-2026', followingDay: '07-01-2027' },
          ],
        }),
      );
    });
    const addrs = await epsomAndEwellAdapter.lookupAddresses(PC);
    expect(addrs).toEqual([{ uprn: '900000005', display: '5 Example Way', postcode: PC }]);
    const out = await epsomAndEwellAdapter.getCollections(addrs[0]);
    expect(out.every(c => c.date >= '2026-12-18')).toBe(true);
    expect(out.map(c => `${c.date}:${c.bin_type}`)).toEqual([
      '2026-12-23:general',
      '2026-12-23:recycling',
      '2026-12-31:recycling',
      '2027-01-07:garden',
    ]);
    expect(out.find(c => c.bin_type === 'recycling')?.frequency).toBe('weekly');
  });

  it('rejects a 403 on the address lookup', async () => {
    route(() => new Response('denied', { status: 403 }));
    await expect(epsomAndEwellAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Surrey Heath ─────────────────────────────────────────────────────────────

describe('Surrey Heath', () => {
  const TEMPLATE = 'https://search.xmap.cloud/fake-id/addressbase/[searchInput]';

  it('only accepts the expected search template', () => {
    expect(searchTemplateFromConfig({ api_key: TEMPLATE })).toBe(TEMPLATE);
    expect(searchTemplateFromConfig({ api_key: 'https://elsewhere.example/[searchInput]' })).toBeNull();
    expect(searchTemplateFromConfig({})).toBeNull();
  });

  it('parses addresses in either shape', () => {
    const row = { uprn: 900000006, postal_address: '6 Example Lane', postcode: 'zz1 1zz' };
    const expected = [{ uprn: '900000006', display: '6 Example Lane', postcode: PC }];
    expect(parseSurreyHeathAddresses({ data: [row] }, PC)).toEqual(expected);
    expect(parseSurreyHeathAddresses({ data: { lpi: [row] } }, PC)).toEqual(expected);
  });

  it('parses next collections, dropping past dates', () => {
    const out = parseSurreyHeathCollections(
      {
        data: [
          { waste_next_collection_type: 'Domestic waste (Black Bin) collection', waste_next_collection_date: '22/12/2026' },
          { waste_next_collection_type: 'Food waste (Green caddy) collection', waste_next_collection_date: '22/12/2026' },
          { waste_next_collection_type: 'Garden waste (Brown Bin) collection', waste_next_collection_date: '17/12/2026' },
          { waste_next_collection_type: 'Recycling (Green Bin) collection', waste_next_collection_date: '29/12/2026' },
        ],
      },
      NOW,
    );
    expect(out.map(c => `${c.date}:${c.bin_type}:${c.colour}`)).toEqual([
      '2026-12-22:food:green',
      '2026-12-22:general:black',
      '2026-12-29:recycling:green',
    ]);
  });

  it('reads the config, searches, then fetches collections', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const calls = route(url => {
      if (url.includes('/councils/by-host/')) return json({ api_key: TEMPLATE });
      if (url.startsWith('https://search.xmap.cloud/')) {
        return json({ data: [{ uprn: '900000007', postal_address: '7 Example Lane', postcode: PC }] });
      }
      if (url.includes('/waste/collection/900000007')) {
        return json({
          data: [{ waste_next_collection_type: 'Recycling (Green Bin) collection', waste_next_collection_date: '23/12/2026' }],
        });
      }
      throw new Error('unexpected fetch');
    });
    const addrs = await surreyHeathAdapter.lookupAddresses('zz11zz');
    expect(addrs).toHaveLength(1);
    expect(calls[1]).toBe('https://search.xmap.cloud/fake-id/addressbase/ZZ11ZZ');
    const out = await surreyHeathAdapter.getCollections(addrs[0]);
    expect(out).toEqual([
      { bin_type: 'recycling', date: '2026-12-23', colour: 'green', frequency: 'unknown', notes: 'Recycling (Green Bin)' },
    ]);
  });

  it('returns [] for a property with no waste record', async () => {
    route(() => json({ message: 'not found' }, 404));
    await expect(surreyHeathAdapter.getCollections({ uprn: '900000008', display: 'x', postcode: PC })).resolves.toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    route(url => (url.includes('/councils/by-host/') ? json({ api_key: TEMPLATE }) : new Response('denied', { status: 403 })));
    await expect(surreyHeathAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on an unexpected address response', async () => {
    route(url => (url.includes('/councils/by-host/') ? json({ api_key: TEMPLATE }) : new Response('<html>oops</html>')));
    await expect(surreyHeathAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});
