// Synthetic tests for the batch 7 south adapters: Test Valley, Winchester,
// East Hampshire and Crawley. fetch is faked; nothing leaves the process.
// Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LookupBlockedError } from '../parsing';
import { aesDecrypt, aesEncrypt } from '../adapters/_itouchvision';
import { testValleyAdapter } from '../adapters/test-valley';
import { winchesterAdapter } from '../adapters/winchester';
import {
  eastHampshireAdapter,
  parseCalendarLink,
  parseCalendarTokens,
  parseEastHampshireAddresses,
  tileBin,
  type CalendarToken,
} from '../adapters/east-hampshire';
import { crawleyAdapter, parseCrawleyAddresses, parseCrawleySchedule } from '../adapters/crawley';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

function stubForbidden() {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
}

function urlOf(input: unknown): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
}

// ── iTouchVision councils (Test Valley, Winchester) ──────────────────────────

function stubItv(collectionDay: unknown[]) {
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = urlOf(input);
    const header = (init?.headers as Record<string, string>)?.P_PARAMETER ?? '';
    const payload = aesDecrypt(header) as Record<string, unknown>;
    if (url.endsWith('/address')) {
      expect(payload.P_POSTCODE).toBe(PC);
      return new Response(
        aesEncrypt({
          ADDRESS: [
            { UPRN: 900000001, FULL_ADDRESS: '1 Example Road, Testville, ZZ1 1ZZ' },
            { UPRN: 900000002, FULL_ADDRESS: '2 Example Road, Testville, ZZ1 1ZZ' },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(aesEncrypt({ collectionDay }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Test Valley', () => {
  it('looks up addresses through iTouchVision with the council ids', async () => {
    const fetchMock = stubItv([]);
    const out = await testValleyAdapter.lookupAddresses(PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testville, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testville, ZZ1 1ZZ', postcode: PC },
    ]);
    const sent = aesDecrypt(
      (fetchMock.mock.calls[0][1] as RequestInit & { headers: Record<string, string> }).headers.P_PARAMETER,
    ) as Record<string, unknown>;
    expect(sent.P_CLIENT_ID).toBe(94);
    expect(sent.P_COUNCIL_ID).toBe(390);
  });

  it('maps bins, fills colours, works out frequency and drops past dates', async () => {
    freezeTime();
    stubItv([
      { binType: 'Household Waste', binColor: '#000000', collectionDay: '17-12-2026', followingDay: '31-12-2026' },
      { binType: 'Recycling', binColor: '#612A16', collectionDay: '24-12-2026', followingDay: '07-01-2027' },
      { binType: 'Food Waste', binColor: '#808080', collectionDay: '23-12-2026', followingDay: '30-12-2026' },
      { binType: 'Garden Waste', binColor: '#31570E', collectionDay: '14-01-2027', followingDay: '14-01-2027' },
    ]);
    const out = await testValleyAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-23', 'food', 'grey', 'weekly'],
      ['2026-12-24', 'recycling', 'brown', 'fortnightly'],
      ['2026-12-30', 'food', 'grey', 'weekly'],
      ['2026-12-31', 'general', 'black', 'fortnightly'],
      ['2027-01-07', 'recycling', 'brown', 'fortnightly'],
      ['2027-01-14', 'garden', 'green', 'unknown'],
    ]);
  });

  it('rejects when the address lookup is refused', async () => {
    stubForbidden();
    await expect(testValleyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

describe('Winchester', () => {
  it('maps the council bin names', async () => {
    freezeTime();
    const fetchMock = stubItv([
      { binType: 'FOOD WASTE: your next weekly collection is on', binColor: '#94969A', collectionDay: '24-12-2026', followingDay: '31-12-2026' },
      { binType: 'General Waste Collection', binColor: '#000000', collectionDay: '24-12-2026', followingDay: '07-01-2027' },
      { binType: 'Glass Collection', binColor: '#646666', collectionDay: '14-01-2027', followingDay: '11-02-2027' },
      { binType: 'Recycling Collection', binColor: '#28724F', collectionDay: '31-12-2026', followingDay: '14-01-2027' },
    ]);
    const out = await winchesterAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out.slice(0, 2).map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-24', 'food', 'grey', 'weekly'],
      ['2026-12-24', 'general', 'black', 'fortnightly'],
    ]);
    expect(out.find(c => c.bin_type === 'glass')).toMatchObject({ date: '2027-01-14', frequency: 'monthly' });
    expect(out.find(c => c.bin_type === 'recycling')).toMatchObject({ colour: 'green' });
    const sent = aesDecrypt(
      (fetchMock.mock.calls[0][1] as RequestInit & { headers: Record<string, string> }).headers.P_PARAMETER,
    ) as Record<string, unknown>;
    expect(sent).toMatchObject({ P_CLIENT_ID: 43, P_COUNCIL_ID: 433, P_UPRN: 900000001 });
  });

  it('rejects when the address lookup is refused', async () => {
    stubForbidden();
    await expect(winchesterAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── East Hampshire ───────────────────────────────────────────────────────────

const EH_SEARCH = {
  name: 'tempLocSearch',
  columns: ['UniqueId', 'Parent', 'DisplayName', 'Type', 'X', 'Y', 'Rank', 'Name', 'Zoom'],
  data: [
    [900000001, 1, '1 Example Road, Testville, ZZ1 1ZZ', 'Property_EHDC', 0, 0, '50%', 'x', 100],
    [900000002, 1, '2 Example Road,  Testville, ZZ1 1ZZ', 'Property_EHDC', 0, 0, '50%', 'x', 100],
    [900000003, 1, '3 Other Lane, Elsewhere, ZZ9 9ZZ', 'Property_EHDC', 0, 0, '1%', 'x', 100],
  ],
  total: 0,
};

describe('East Hampshire', () => {
  it('keeps only addresses in the searched postcode', () => {
    expect(parseEastHampshireAddresses(EH_SEARCH, PC)).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testville, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testville, ZZ1 1ZZ', postcode: PC },
    ]);
    expect(parseEastHampshireAddresses({ columns: EH_SEARCH.columns, data: [] }, PC)).toEqual([]);
  });

  it('reads the calendar link', () => {
    expect(
      parseCalendarLink({ Results: { Bin_Calendar: { _Calendar: 'https://www.easthants.gov.uk/mainline-9|9' } } }),
    ).toBe('https://www.easthants.gov.uk/mainline-9');
    expect(parseCalendarLink({ Results: {} })).toBeNull();
    expect(parseCalendarLink({ Results: { Bin_Calendar: { _Calendar: 'https://example.test/x.pdf|1' } } })).toBeNull();
  });

  it('classifies tile colours', () => {
    expect(tileBin('#39a935')).toBe('general');
    expect(tileBin('#666666')).toBe('recycling');
    expect(tileBin('#ffffff')).toBeNull();
    expect(tileBin('#f9a900')).toBeNull();
  });

  it('turns calendar tokens into dated collections, dropping past days', () => {
    const tokens: CalendarToken[] = [
      { kind: 'text', text: 'CALENDAR' },
      { kind: 'fill', colour: '#ec007a' },
      { kind: 'text', text: 'DEC 2026' },
      { kind: 'fill', colour: '#39a935' },
      { kind: 'text', text: 'TUE 15' },
      { kind: 'fill', colour: '#666666' },
      { kind: 'fill', colour: '#ffffff' },
      { kind: 'text', text: 'TUE 22' },
      { kind: 'fill', colour: '#f9a900' },
      { kind: 'fill', colour: '#39a935' },
      { kind: 'text', text: 'WED 30' },
      { kind: 'text', text: 'JAN 2027' },
      { kind: 'fill', colour: '#666666' },
      { kind: 'text', text: 'WED 6' },
      { kind: 'text', text: 'Rubbish' },
    ];
    const out = parseCalendarTokens(tokens, '2026-12-18');
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'recycling', 'black'],
      ['2026-12-30', 'general', 'green'],
      ['2027-01-06', 'recycling', 'black'],
    ]);
  });

  it('looks up addresses from the iShare search', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(EH_SEARCH), { status: 200 })));
    const out = await eastHampshireAdapter.lookupAddresses('zz11zz');
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
  });

  it('returns nothing when a property has no calendar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ Results: {} }), { status: 200 })));
    await expect(
      eastHampshireAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC }),
    ).resolves.toEqual([]);
  });

  it('rejects when the address lookup is refused', async () => {
    stubForbidden();
    await expect(eastHampshireAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on an unexpected address page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>oops</html>', { status: 200 })));
    await expect(eastHampshireAdapter.lookupAddresses(PC)).rejects.toThrow(/unexpected/);
  });
});

// ── Crawley ──────────────────────────────────────────────────────────────────

const CR_ADDRESSES = {
  integration: {
    transformed: {
      rows_data: {
        '900000001': { display: '1 Example Road, Testville, ZZ1 1ZZ', uprn: '900000001', usrn: '9000001', postcode: PC },
        '900000002': { display: '2 Example Road, Testville, ZZ1 1ZZ', uprn: '900000002', usrn: '9000001', postcode: PC },
      },
    },
  },
};

const CR_SCHEDULE = {
  integration: {
    transformed: {
      rows_data: {
        '0': {
          result: 'success',
          noCollections: 'false',
          rubbishDateCurrent: 'Tuesday 15 December',
          rubbishDateNext: 'Tuesday 22 December',
          rubbishService: 'Rubbish Bin 140ltr',
          recycleDateCurrent: 'Tuesday 15 December',
          recycleDateNext: 'Wednesday 30 December',
          recycleService: 'Recycling Bin 240ltr',
          greenDateCurrent: '',
          greenDateNext: '',
          foodDateCurrent: 'Friday 18 December',
          foodDateNext: 'Tuesday 22 December',
          foodService: '',
        },
      },
    },
  },
};

describe('Crawley', () => {
  it('parses the address rows', () => {
    expect(parseCrawleyAddresses(CR_ADDRESSES, PC)).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testville, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testville, ZZ1 1ZZ', postcode: PC },
    ]);
  });

  it('parses the schedule, dropping past dates', () => {
    const out = parseCrawleySchedule(CR_SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.notes])).toEqual([
      ['2026-12-18', 'food', 'grey', 'Food waste'],
      ['2026-12-22', 'general', 'green', 'Rubbish Bin 140ltr'],
      ['2026-12-22', 'food', 'grey', 'Food waste'],
      ['2026-12-30', 'recycling', 'red', 'Recycling Bin 240ltr'],
    ]);
  });

  it('runs the session, USRN and schedule lookups', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = urlOf(input);
      if (url.includes('/authapi/isauthenticated')) {
        return new Response(JSON.stringify({ 'auth-session': 'fake-sid' }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (url.includes('id=57758beebe7a3')) {
        expect(body.formValues.Address.uprn.value).toBe('900000001');
        return new Response(
          JSON.stringify({ integration: { transformed: { rows_data: { '0': { usrn: '9000001' } } } } }),
          { status: 200 },
        );
      }
      if (url.includes('id=5b4f0ec5f13f4')) {
        expect(body.formValues.Address.address.value.Address.usrn.value).toBe('9000001');
        expect(body.formValues.Address.dayConverted.value).toBe('18/12/2026');
        return new Response(JSON.stringify(CR_SCHEDULE), { status: 200 });
      }
      return new Response(JSON.stringify(CR_ADDRESSES), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const addrs = await crawleyAdapter.lookupAddresses(PC);
    expect(addrs).toHaveLength(2);
    const out = await crawleyAdapter.getCollections(addrs[0]);
    expect(out).toHaveLength(4);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) =>
        urlOf(input).includes('/authapi/')
          ? new Response(JSON.stringify({ 'auth-session': 'fake-sid' }), { status: 200 })
          : new Response('Forbidden', { status: 403 }),
      ),
    );
    await expect(crawleyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('rejects when the session itself is refused', async () => {
    stubForbidden();
    await expect(crawleyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
