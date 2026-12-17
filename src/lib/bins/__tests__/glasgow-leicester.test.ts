// Synthetic tests for the Glasgow and Leicester (Biffa) adapters. fetch is
// faked; nothing leaves the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  calendarToCollections,
  glasgowAdapter,
  parseAddressGrid,
  parsePrintCalendar,
  tidyAddress,
  uprnFromRedirect,
} from '../adapters/glasgow';
import {
  asRows,
  leicesterAdapter,
  parseBiffaDate,
  rowsToAddresses,
  servicesToCollections,
} from '../adapters/leicester';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── Leicester ────────────────────────────────────────────────────────────────

describe('Leicester parsing', () => {
  it('accepts anyType as an array, a single object, or missing', () => {
    expect(asRows({ anyType: [{ a: 1 }, { a: 2 }] })).toHaveLength(2);
    expect(asRows({ anyType: { a: 1 } })).toEqual([{ a: 1 }]);
    expect(asRows({})).toEqual([]);
    expect(asRows(null)).toEqual([]);
  });

  it('maps address rows and drops rows without a UPRN', () => {
    const out = rowsToAddresses(
      [
        { UPRNID: '000000000101', UPRNAddress: '1 Example Road, Leicester, ZZ1 1ZZ' },
        { UPRNID: '', UPRNAddress: 'No UPRN' },
        { UPRNID: '000000000101', UPRNAddress: 'Duplicate' },
      ],
      PC,
    );
    expect(out).toEqual([{ uprn: '000000000101', display: '1 Example Road, Leicester, ZZ1 1ZZ', postcode: PC }]);
  });

  it('parses dd/mm/yy dates and rejects impossible ones', () => {
    expect(parseBiffaDate('18/12/26')).toBe('2026-12-18');
    expect(parseBiffaDate('5/1/2027')).toBe('2027-01-05');
    expect(parseBiffaDate('31/02/27')).toBeNull();
    expect(parseBiffaDate('soon')).toBeNull();
  });

  it('turns services into upcoming collections', () => {
    const out = servicesToCollections(
      [
        { ServiceModeDesc: 'Refuse', ServiceDueDate: '18/12/26', ServiceFrequency: '7' },
        { ServiceModeDesc: 'Recycling', ServiceDueDate: '18/12/26', ServiceFrequency: '7' },
        { ServiceModeDesc: 'Refuse', ServiceDueDate: '01/12/26', ServiceFrequency: '7' },
      ],
      NOW,
    );
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-18', 'general', 'black', 'weekly'],
      ['2026-12-18', 'recycling', 'orange', 'weekly'],
    ]);
  });
});

describe('leicesterAdapter', () => {
  function stubBiffa(addresses: unknown, details: unknown) {
    const calls: URLSearchParams[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const body = new URLSearchParams(String(init?.body));
      calls.push(body);
      const json = body.get('action') === 'get_uprn_api' ? addresses : details;
      return new Response(JSON.stringify(json), { status: 200 });
    }));
    return calls;
  }

  it('finds a postcode with a single address (object-shaped anyType)', async () => {
    const calls = stubBiffa({ anyType: { UPRNID: '000000000123', UPRNAddress: '2 Example Road' } }, {});
    const addresses = await leicesterAdapter.lookupAddresses('zz1  1zz');
    expect(addresses).toEqual([{ uprn: '000000000123', display: '2 Example Road', postcode: PC }]);
    expect(calls[0].get('postcode')).toBe(PC);
  });

  it('pads the UPRN and returns collections', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const calls = stubBiffa({}, {
      anyType: [
        { ServiceModeDesc: 'Refuse', ServiceDueDate: '21/12/26', ServiceFrequency: '7' },
        { ServiceModeDesc: 'Recycling', ServiceDueDate: '22/12/26', ServiceFrequency: '7' },
      ],
    });
    const out = await leicesterAdapter.getCollections({ uprn: '123', display: 'x', postcode: PC });
    expect(calls[0].get('uprn')).toBe('000000000123');
    expect(out.map(c => c.bin_type)).toEqual(['general', 'recycling']);
  });

  it('returns nothing when the details are empty', async () => {
    stubBiffa({}, {});
    expect(await leicesterAdapter.getCollections({ uprn: '123', display: 'x', postcode: PC })).toEqual([]);
  });
});

// ── Glasgow ──────────────────────────────────────────────────────────────────

const HIDDEN = (vs: string) =>
  `<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="${vs}" />` +
  '<input type="hidden" name="__VIEWSTATEGENERATOR" id="__VIEWSTATEGENERATOR" value="GEN" />' +
  `<input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="EV-${vs}" />`;

const selectRow = (i: number, text: string) =>
  `<tr class="DataGrid${i % 2 ? 'Alternating' : ''}ItemStyle"><td align="center"></td>` +
  `<td align="center"><a id="Application_Addresses_Select${i}" title="select this address" ` +
  `href="javascript:__doPostBack(&#39;ctl00$Application$Addresses$Select${i}&#39;,&#39;&#39;)">Select</a></td>` +
  `<td>${text}</td></tr>`;

const expandRow = (i: number, text: string) =>
  `<tr class="DataGrid${i % 2 ? 'Alternating' : ''}ItemStyle"><td align="center">` +
  `<input type="image" name="ctl00$Application$Addresses$Expand${i}" id="Application_Addresses_Expand${i}" ` +
  `title="this address has 2 matching addresses" src="..\\Images\\Gazetteer\\Expand.png" /></td>` +
  `<td align="center"></td><td>${text}</td></tr>`;

const pager = (current: number, others: number[]) =>
  `<tr class="DataGridPagerStyle"><td colspan="4"><span>${current}</span>` +
  others.map(n => `<a id="Application_Addresses_Page${n}" href="javascript:__doPostBack(&#39;ctl00$Application$Addresses$Page${n}&#39;,&#39;&#39;)">${n}</a>`).join('') +
  '</td></tr>';

const gridPage = (vs: string, rows: string[], pg = pager(1, [])) =>
  `<html><form>${HIDDEN(vs)}<table class="DataGrid"><tr><td class="DataGridHeaderStyle"></td>` +
  `<td class="DataGridHeaderStyle">Select</td><td class="DataGridHeaderStyle">Address</td></tr>` +
  `${rows.join('')}${pg}</table></form></html>`;

function dayCell(day: number, icons: string[] = []) {
  const imgs = icons.map(c => `<img src="../Images/Bins/cal_${c}.png" alt="${c} Bin" />`).join(' ');
  return `<td class="calendar-day"><table><tr><td align="right" colspan="2">${day}</td></tr>` +
    `<tr><td>${imgs}</td><td></td></tr><tr><td></td><td><img src="../Images/Bins/spacer.png" /></td></tr></table></td>`;
}

function monthTable(name: string, days: Record<number, string[]>, count = 31) {
  const cells = Array.from({ length: count }, (_, i) => dayCell(i + 1, days[i + 1])).join('');
  return `<table title="Calendar"><tr><td colspan="7">${name}</td></tr><tr>${cells}</tr></table>`;
}

const LEGEND =
  '<p>General Waste <img src="../Images/Bins/cal_green.png" alt="General Waste" class="Image"/>' +
  ' Glass <img src="../Images/Bins/cal_purple.png" alt="Glass" class="Image"/></p>';

describe('Glasgow parsing', () => {
  it('reads select rows, expand rows and pager links', () => {
    const html = gridPage('A', [
      selectRow(0, '1 Example Street, Glasgow, ZZ1 1ZZ'),
      expandRow(1, '3 Example Street, Glasgow, ZZ1 1ZZ'),
    ], pager(1, [2]));
    const grid = parseAddressGrid(html);
    expect(grid.rows).toEqual([
      { kind: 'select', target: 'ctl00$Application$Addresses$Select0', text: '1 Example Street, Glasgow, ZZ1 1ZZ' },
      { kind: 'expand', target: 'ctl00$Application$Addresses$Expand1', text: '3 Example Street, Glasgow, ZZ1 1ZZ' },
    ]);
    expect([...grid.pages]).toEqual([[2, 'ctl00$Application$Addresses$Page2']]);
  });

  it('gets the UPRN from the select redirect', () => {
    expect(uprnFromRedirect('/forms/refuseandrecyclingcalendar/CollectionsCalendar.aspx?UPRN=900000000001', '')).toBe('900000000001');
    expect(uprnFromRedirect(null, '<a href="CollectionsCalendar.aspx?UPRN=42">here</a>')).toBe('42');
    expect(uprnFromRedirect(null, '')).toBeNull();
  });

  it('drops the repeated postcode from the display address', () => {
    expect(tidyAddress('Flat 1/1, 3 Example Street, Glasgow, ZZ1 1ZZ', 'zz11zz')).toBe('Flat 1/1, 3 Example Street, Glasgow');
  });

  it('parses month tables but not the legend after the 31st', () => {
    const html = monthTable('January', { 7: ['Grey'], 14: ['Green', 'Brown'] }) +
      monthTable('December', { 23: ['Blue'], 31: ['Purple'] }) + LEGEND;
    expect(parsePrintCalendar(html, 2027)).toEqual([
      { date: '2027-01-07', key: 'grey' },
      { date: '2027-01-14', key: 'green' },
      { date: '2027-01-14', key: 'brown' },
      { date: '2027-12-23', key: 'blue' },
      { date: '2027-12-31', key: 'purple' },
    ]);
  });

  it('keeps upcoming collections, maps streams and infers frequency', () => {
    const out = calendarToCollections(
      [
        { date: '2026-12-02', key: 'brown' },
        { date: '2026-12-16', key: 'brown' },
        { date: '2026-12-30', key: 'brown' },
        { date: '2026-12-23', key: 'blue' },
        { date: '2026-12-23', key: 'grey' },
        { date: '2027-01-06', key: 'green' },
        { date: '2027-01-27', key: 'green' },
        { date: '2028-01-01', key: 'green' },
      ],
      NOW,
    );
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-23', 'recycling', 'blue', 'unknown'],
      ['2026-12-23', 'recycling', 'grey', 'unknown'],
      ['2026-12-30', 'garden', 'brown', 'fortnightly'],
      ['2027-01-06', 'general', 'green', 'unknown'],
      ['2027-01-27', 'general', 'green', 'unknown'],
    ]);
    expect(out.find(c => c.colour === 'brown')?.notes).toMatch(/organic/i);
  });
});

describe('glasgowAdapter', () => {
  const BLANK = gridPage('BLANK', []).replace(/<table[\s\S]*<\/table>/, '');
  const PAGE1 = gridPage('P1', [
    selectRow(0, '1 Example Street, Glasgow, ZZ1 1ZZ'),
    expandRow(1, '3 Example Street, Glasgow, ZZ1 1ZZ'),
  ], pager(1, [2]));
  const PAGE2 = gridPage('P2', [selectRow(0, '5 Example Street, Glasgow, ZZ1 1ZZ')], pager(2, [1]));
  const FLATS = gridPage('FLATS', [
    selectRow(0, 'Flat 0/1, 3 Example Street, Glasgow, ZZ1 1ZZ'),
    selectRow(1, 'Flat 0/2, 3 Example Street, Glasgow, ZZ1 1ZZ'),
  ]);
  const UPRNS: Record<string, string> = {
    'P1:Select0': '900000000001',
    'P2:Select0': '900000000005',
    'FLATS:Select0': '900000000031',
    'FLATS:Select1': '900000000032',
  };

  function stubGlasgow() {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('PrintCalendar.aspx')) {
        const year = Number(new URL(url).searchParams.get('Year'));
        const html = year === 2026
          ? monthTable('December', { 23: ['Blue'], 30: ['Brown'] })
          : monthTable('January', { 6: ['Green'] });
        return new Response(html + LEGEND, { status: 200 });
      }
      if (!init?.method || init.method === 'GET') return new Response(BLANK, { status: 200 });
      const body = new URLSearchParams(String(init.body));
      const vs = body.get('__VIEWSTATE');
      expect(body.get('__EVENTVALIDATION')).toBe(`EV-${vs}`);
      const target = body.get('__EVENTTARGET') ?? '';
      if (body.get('ctl00$Application$Addresses$Search')) return new Response(PAGE1, { status: 200 });
      if (body.has('ctl00$Application$Addresses$Expand1.x')) return new Response(FLATS, { status: 200 });
      if (target.endsWith('$Page2')) return new Response(PAGE2, { status: 200 });
      const sel = /Select\d+$/.exec(target);
      if (sel) {
        const uprn = UPRNS[`${vs}:${sel[0]}`];
        return new Response('<h2>Object moved</h2>', {
          status: 302,
          headers: { Location: `/forms/refuseandrecyclingcalendar/CollectionsCalendar.aspx?UPRN=${uprn}` },
        });
      }
      return new Response('nope', { status: 500 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('walks pages and flat expansions to collect every UPRN', async () => {
    stubGlasgow();
    const addresses = await glasgowAdapter.lookupAddresses('zz1 1zz');
    expect(addresses.map(a => [a.uprn, a.display])).toEqual([
      ['900000000001', '1 Example Street, Glasgow'],
      ['900000000031', 'Flat 0/1, 3 Example Street, Glasgow'],
      ['900000000032', 'Flat 0/2, 3 Example Street, Glasgow'],
      ['900000000005', '5 Example Street, Glasgow'],
    ]);
    expect(addresses.every(a => a.postcode === PC)).toBe(true);
  });

  it('reads this year and next year from the printable calendar', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const fetchMock = stubGlasgow();
    const out = await glasgowAdapter.getCollections({ uprn: '900000000001', display: 'x', postcode: PC });
    expect(out.map(c => [c.date, c.colour])).toEqual([
      ['2026-12-23', 'blue'],
      ['2026-12-30', 'brown'],
      ['2027-01-06', 'green'],
    ]);
    const urls = fetchMock.mock.calls.map(c => String(c[0]));
    expect(urls.some(u => u.includes('UPRN=900000000001&Year=2026'))).toBe(true);
    expect(urls.some(u => u.includes('UPRN=900000000001&Year=2027'))).toBe(true);
  });

  it('returns no addresses when the search fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    expect(await glasgowAdapter.lookupAddresses(PC)).toEqual([]);
  });
});
