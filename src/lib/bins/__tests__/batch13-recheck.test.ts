// Synthetic tests for the batch 13 recheck fixes (Bexley, Angus, Scottish
// Borders). fetch is faked; nothing leaves the process. Postcodes, UPRNs and
// addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bexleyAdapter, parseCollections as bexleyParse } from '../adapters/bexley';
import { angusAdapter, parseCollectionRows } from '../adapters/angus';
import {
  extractIsJsonArray,
  parseAddresses as bordersAddresses,
  parseCollections as bordersCollections,
  scottishBordersAdapter,
} from '../adapters/scottish-borders';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function html(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/html', ...headers } });
}
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// ── Bexley ────────────────────────────────────────────────────────────────────

function bexleyService(label: string, subtitle: string | null, rows: Array<[string, string]>): string {
  const sub = subtitle ? `<div class="waste-service-subtitle">${subtitle}</div>` : '';
  const dl = rows
    .map(([k, v]) => `<div class="govuk-summary-list__row"><dt class="govuk-summary-list__key">${k}</dt><dd class="govuk-summary-list__value">${v}</dd></div>`)
    .join('');
  return `<div class="waste-service-grid">
    <div class="waste-service-grid--service-name"><h3 class="govuk-heading-m waste-service-name">${label}${sub}</h3></div>
    <div class="waste-service-grid--service-image"></div>
    <div class="waste-service-grid--service-description"><dl class="govuk-summary-list">${dl}</dl></div>
  </div>`;
}

const BEXLEY_PAGE = [
  bexleyService('Blue Lidded Wheelie Bin', 'Paper and card', [
    ['Frequency', 'Fortnightly'], ['Next collection', 'Tuesday 22 December 2026'], ['Last collection', 'Tuesday 8 December 2026'],
  ]),
  bexleyService('Brown Caddy', 'Food waste', [
    ['Frequency', 'Weekly'], ['Next collection', 'Tuesday 22 December 2026'], ['Last collection', 'Tuesday 15 December 2026'],
  ]),
  bexleyService('Green Wheelie Bin', 'Non-recyclable waste', [
    ['Frequency', 'Fortnightly'], ['Next collection', 'Tuesday 29 December 2026'],
  ]),
  bexleyService('White Lidded Wheelie Bin', 'Plastics, cans and glass', [
    ['Frequency', 'Fortnightly'], ['Next collection', 'Tuesday 22 December 2026'],
  ]),
  bexleyService('Clear Sacks', 'For: paper and cardboard plastic bottles food and drinks cans', [
    ['Frequency', 'Weekly'], ['Next collection', 'Wednesday 16 December 2026'],
  ]),
  bexleyService('Bulky waste', null, [['Cost', 'From £50.00']]),
  bexleyService('Brown Wheelie Bin', null, []),
].join('\n');

describe('Bexley parsing', () => {
  it('reads one collection per service block, typed from its own heading', () => {
    const out = bexleyParse(BEXLEY_PAGE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-22', 'recycling', 'blue', 'fortnightly'],
      ['2026-12-22', 'food', 'brown', 'weekly'],
      ['2026-12-29', 'general', 'green', 'fortnightly'],
      ['2026-12-22', 'recycling', 'white', 'fortnightly'],
    ]);
  });

  it('drops past dates and services without a next collection', () => {
    const out = bexleyParse(BEXLEY_PAGE, NOW);
    expect(out.some(c => c.date === '2026-12-16')).toBe(false);
    expect(out.some(c => /Bulky|Brown Wheelie/.test(c.notes ?? ''))).toBe(false);
  });
});

describe('bexleyAdapter', () => {
  it('parses the address dropdown', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html(
      '<select><option value="">Select</option><option value="100000001">1 Example Road</option><option value="100000002">2 Example Road</option></select>',
    )));
    const out = await bexleyAdapter.lookupAddresses(PC);
    expect(out.map(a => a.uprn)).toEqual(['100000001', '100000002']);
  });

  it('rejects when the address lookup answers 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html('Forbidden', 403)));
    await expect(bexleyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Angus ─────────────────────────────────────────────────────────────────────

describe('Angus parsing', () => {
  it('maps the form colours, keeps upcoming dates and reads frequency', () => {
    const out = parseCollectionRows([
      { binDate: '2026-12-10', binTypeList: 'Grey', binCollected: ' every 4 weeks' },
      { binDate: '2026-12-21', binTypeList: 'Brown', binCollected: ' weekly' },
      { binDate: '2026-12-24', binTypeList: 'Purple', binCollected: ' every 2 weeks' },
      { binDate: '2027-01-07', binTypeList: 'Blue', binCollected: ' every 4 weeks' },
      { binDate: '2027-02-11', binTypeList: 'Green', binCollected: ' every 2 weeks' },
      { binDate: '', binTypeList: 'Grey' },
    ], NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-21', 'food', 'brown', 'weekly'],
      ['2026-12-24', 'general', 'purple', 'fortnightly'],
      ['2027-01-07', 'recycling', 'blue', 'monthly'],
      ['2027-02-11', 'garden', 'green', 'fortnightly'],
    ]);
  });
});

describe('angusAdapter', () => {
  function stubAngus(addressRows: unknown, collectionRows: unknown = {}) {
    const calls: Array<{ url: string; body?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body as string | undefined });
      if (url.includes('/authapi/isauthenticated')) return json({ 'auth-session': 'sid123' });
      if (url.includes('id=686cdfffd9945')) return json({ integration: { transformed: { rows_data: { 0: { formatted_search: PC } } } } });
      if (url.includes('id=65a5507c8d3e6')) return json({ integration: { transformed: { rows_data: addressRows } } });
      if (url.includes('id=66587d491feab')) return json({ integration: { transformed: { rows_data: collectionRows } } });
      return html('not found', 404);
    }));
    return calls;
  }

  it('formats the postcode, then reads address rows', async () => {
    const calls = stubAngus({
      0: { UPRN: '900000001', display: '1 Example Road, Testtown', postcode: PC },
      1: { UPRN: '900000002', display: '2 Example Road, Testtown', postcode: PC },
    });
    const out = await angusAdapter.lookupAddresses(PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testtown', postcode: PC },
    ]);
    const addrCall = calls.find(c => c.url.includes('id=65a5507c8d3e6'))!;
    expect(JSON.parse(addrCall.body!).formValues['Section 3'].formatted_search.value).toBe(PC);
  });

  it('returns [] when the postcode has no addresses', async () => {
    stubAngus([]);
    expect(await angusAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('sends the UPRN and today to the collections lookup', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const calls = stubAngus([], { 0: { binDate: '2026-12-21', binTypeList: 'Brown', binCollected: ' weekly' } });
    const out = await angusAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(1);
    const body = JSON.parse(calls.find(c => c.url.includes('id=66587d491feab'))!.body!);
    expect(body.formValues['Section 3'].serviceUPRN.value).toBe('900000001');
    expect(body.formValues['Section 3'].currentDate.value).toBe('2026-12-17');
  });

  it('rejects when the address lookup answers 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html('Forbidden', 403)));
    await expect(angusAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Scottish Borders ─────────────────────────────────────────────────────────

const TOKEN = '<input name="__RequestVerificationToken" type="hidden" value="tok123" />';
const FORM = `<form id="frmSelectPremises"><input class="form-control" type="text" id="SelectedPostcode" name="SelectedPostcode" value="" />${TOKEN}</form>`;
const PREMISES = [
  { id: 1, UPRN: 900000001.0, Premises: '1 Example Road [Testtown]', PostCode: PC },
  { id: 2, UPRN: 900000002, Premises: '2 Example Road', PostCode: PC },
];
const EVENTS = [
  { Subject: 'General Waste', StartTime: '2026-12-10T00:00:00' },
  { Subject: 'General Waste', StartTime: '2026-12-18T00:00:00' },
  { Subject: 'Recycling', StartTime: '2026-12-24T00:00:00' },
  { Subject: 'Food Waste', StartTime: '2026-12-24T00:00:00' },
];
const EMPTY_PAGE = `<html>${FORM}<script>new ejs.schedule.Schedule({"eventSettings":{"dataSource": ejs.data.DataUtil.parse.isJson([])}}).appendTo("#s");</script></html>`;
const ADDR_PAGE =
  `<html>${FORM}<script>new ejs.dropdowns.DropDownList({"dataSource": ejs.data.DataUtil.parse.isJson(${JSON.stringify(PREMISES)}),"fields":{"text":"Premises","value":"UPRN"}}).appendTo("#Premises");` +
  `new ejs.schedule.Schedule({"eventSettings":{"dataSource": ejs.data.DataUtil.parse.isJson([])}}).appendTo("#s");</script></html>`;
const SCHEDULE_PAGE =
  `<html>${FORM}<script>new ejs.dropdowns.DropDownList({"dataSource": ejs.data.DataUtil.parse.isJson(${JSON.stringify(PREMISES)})}).appendTo("#Premises");` +
  `new ejs.schedule.Schedule({"eventSettings":{"dataSource": ejs.data.DataUtil.parse.isJson(${JSON.stringify(EVENTS)})}}).appendTo("#s");</script></html>`;

describe('Scottish Borders parsing', () => {
  it('extracts the array after a marker, with brackets inside strings', () => {
    const page = 'a ejs.data.DataUtil.parse.isJson([1]) new X({ ejs.data.DataUtil.parse.isJson([{"a":"[x]"}]) })';
    expect(extractIsJsonArray(page, 'new X')).toEqual([{ a: '[x]' }]);
    expect(extractIsJsonArray(page, 'missing')).toBeNull();
  });

  it('reads addresses with whole-number UPRNs', () => {
    expect(bordersAddresses(ADDR_PAGE, PC).map(a => a.uprn)).toEqual(['900000001', '900000002']);
  });

  it('returns [] when the page has no address list, and throws on an unknown page', () => {
    expect(bordersAddresses(EMPTY_PAGE, PC)).toEqual([]);
    expect(() => bordersAddresses('<html>maintenance</html>', PC)).toThrow();
  });

  it('keeps today and later, typed from the subject', () => {
    const out = bordersCollections(SCHEDULE_PAGE, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-18', 'general'],
      ['2026-12-24', 'recycling'],
      ['2026-12-24', 'food'],
    ]);
  });
});

describe('scottishBordersAdapter', () => {
  it('carries the antiforgery cookie and token through the postcode search', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let searched = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('handler=SearchPostcode')) {
        searched = true;
        return html('', 302, { Location: '/Embeddable/CollectionCalendar', 'Set-Cookie': 'SelectedPostcode=ZZ; path=/' });
      }
      return searched ? html(ADDR_PAGE) : html(EMPTY_PAGE, 200, { 'Set-Cookie': '.AspNetCore.Antiforgery.x=af1; path=/' });
    }));
    const out = await scottishBordersAdapter.lookupAddresses(PC);
    expect(out).toHaveLength(2);
    const post = calls.find(c => c.url.includes('SearchPostcode'))!;
    expect(String(post.init?.body)).toContain('__RequestVerificationToken=tok123');
    expect((post.init?.headers as Record<string, string>).Cookie).toContain('.AspNetCore.Antiforgery.x=af1');
  });

  it('reads the schedule after selecting the premises', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('handler=SelectPrem') ? html(SCHEDULE_PAGE) : html(EMPTY_PAGE),
    ));
    const out = await scottishBordersAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
  });

  it('rejects when the address lookup answers 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html('Forbidden', 403)));
    await expect(scottishBordersAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
