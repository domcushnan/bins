// Synthetic tests for the Slough waste dashboard adapter. fetch is faked;
// nothing leaves the process. Postcode, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  eventsToCollections,
  extractEmbeddedJson,
  premisesToAddresses,
  sloughAdapter,
} from '../adapters/slough';

const PC = 'ZZ1 1ZZ';
const TOKEN = '<input name="__RequestVerificationToken" type="hidden" value="tok123" />';

const PREMISES = [
  { id: 1, UPRN: 100000001.0, Premises: '1 Example Road', Street: 'Example Road', Town: 'Slough', PostCode: PC },
  { id: 2, UPRN: 100000002, Premises: 'Flat 2, 3 Example Road', Street: 'Example Road', Town: 'Slough', PostCode: PC },
];

const EVENTS = [
  { Subject: 'WASTE', StartTime: '2026-12-01T00:00:00', Status: 'Closed-Complete' },
  { Subject: 'RECYCLING', StartTime: '2026-12-24T00:00:00', Status: 'Not Started' },
  { Subject: 'WASTE', StartTime: '2026-12-24T00:00:00', Status: 'Not Started' },
  { Subject: 'FOOD', StartTime: '2026-12-31T00:00:00', Status: 'Not Started' },
];

const searchPage = `<html><form>${TOKEN}</form><script>var d = ${'ejs.data.DataUtil.parse.isJson('}${JSON.stringify(PREMISES)});</script></html>`;
const schedulePage =
  `<html><form>${TOKEN}</form><script>var p = ejs.data.DataUtil.parse.isJson(${JSON.stringify(PREMISES)});` +
  `var s = { eventSettings: { dataSource: ejs.data.DataUtil.parse.isJson(${JSON.stringify(EVENTS)}) } };</script></html>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Slough parsing', () => {
  it('extracts embedded JSON, including brackets inside strings', () => {
    const html = 'x ejs.data.DataUtil.parse.isJson([{"a":"[not] a bracket"},{"a":"b"}]) y';
    expect(extractEmbeddedJson<{ a: string }>(html)).toEqual([{ a: '[not] a bracket' }, { a: 'b' }]);
  });

  it('turns premises into addresses with whole-number UPRNs', () => {
    const addresses = premisesToAddresses(PREMISES, PC);
    expect(addresses.map(a => a.uprn)).toEqual(['100000001', '100000002']);
    expect(addresses[0].display).toBe('1 Example Road, Slough');
    expect(addresses[0].postcode).toBe(PC);
  });

  it('keeps upcoming events only and maps bin types', () => {
    const out = eventsToCollections(EVENTS, new Date('2026-12-17T09:00:00Z'));
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-24', 'recycling'],
      ['2026-12-24', 'general'],
      ['2026-12-31', 'food'],
    ]);
  });
});

describe('sloughAdapter', () => {
  function stubDashboard() {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (method === 'POST') {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('__RequestVerificationToken')).toBe('tok123');
        expect(body.get('SelectedPostcode')).toBe(PC);
        const next = url.includes('handler=SelectPrem') ? '/PublicDashboard?view=schedule' : '/PublicDashboard?view=search';
        return new Response(null, { status: 302, headers: { location: next, 'set-cookie': 'session=abc; path=/' } });
      }
      if (url.endsWith('view=search')) return new Response(searchPage, { status: 200 });
      if (url.endsWith('view=schedule')) return new Response(schedulePage, { status: 200 });
      return new Response(`<html>${TOKEN}</html>`, { status: 200, headers: { 'set-cookie': 'antiforgery=xyz; path=/' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    return { fetchMock, calls };
  }

  it('looks up addresses through the postcode search', async () => {
    stubDashboard();
    const addresses = await sloughAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
  });

  it('selects the premises and returns upcoming collections', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T09:00:00Z'));
    const { fetchMock, calls } = stubDashboard();
    const out = await sloughAdapter.getCollections({ uprn: '100000002', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
    const selectCall = fetchMock.mock.calls.find(c => String(c[0]).includes('handler=SelectPrem'));
    expect(new URLSearchParams(String(selectCall?.[1]?.body)).get('SelectedPremises')).toBe('100000002');
    const cookieHeaders = fetchMock.mock.calls.map(c => (c[1]?.headers as Record<string, string> | undefined)?.Cookie);
    expect(cookieHeaders.some(h => h?.includes('session=abc'))).toBe(true);
    expect(calls[0]).toBe('GET https://waste.slough.gov.uk/PublicDashboard');
  });

  it('throws when the dashboard is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(sloughAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});
