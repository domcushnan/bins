// Synthetic tests for the batch 5 east adapters (Ipswich, Tendring, Braintree,
// Epping Forest). fetch is faked; nothing leaves the process. Postcodes,
// UPRNs, streets and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ipswichAdapter,
  parseIpswichSchedule,
  parseIpswichSections,
  parseIpswichStreetList,
} from '../adapters/ipswich';
import { parseTendringAddresses, parseTendringCollections, tendringAdapter } from '../adapters/tendring';
import {
  braintreeAdapter,
  extractBraintreeToken,
  parseBraintreeAddresses,
  parseBraintreeCollections,
} from '../adapters/braintree';
import { eppingForestAdapter, parseEppingAddresses, parseEppingCollections } from '../adapters/epping-forest';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    ...init,
  });
}

// ── Ipswich ──────────────────────────────────────────────────────────────────

const IPSWICH_STREETS = ['Example Road', 'Sample Street', "Test's Lane"];
const ipswichSearchPage =
  `<form><input class="x" data-autocomplete="${JSON.stringify(IPSWICH_STREETS).replace(/"/g, '&quot;').replace(/'/g, '&#39;')}" ` +
  `id="street-name" name="street-name" type="text" value=""></form>`;
const ipswichResults =
  '<h2>Search results</h2><ul>' +
  '<li><a href="/bin-collection/weeks/10">Example Road: 1 to 21</a></li>' +
  '<li><a href="/bin-collection/weeks/11">Example Road: 23 and above</a></li></ul>';

function ipswichEntry(day: number, monthYear: string, collected: string[], notCollected: string[] = []): string {
  const li = (items: string[]) =>
    items.map(i => `<li class="${i.split(':')[0]}">${i.split(':')[1]}</li>`).join('');
  return (
    `<div><dt class="ibc-calendar-entry"><div class="ibc-calendar-entry__day">Thursday</div>` +
    `<div class="ibc-calendar-entry__date">${day}<span class="ibc-visually-hidden">th</span></div>` +
    `<div class="ibc-calendar-entry__month">${monthYear}</div></dt>` +
    `<dd class="ibc-calendar-entry__details"><p>To be collected:</p><ul>${li(collected)}</ul>` +
    (notCollected.length ? `<p>Will <strong>not</strong> be collected:</p><ul>${li(notCollected)}</ul>` : '') +
    `</dd></div>`
  );
}

const ipswichSchedule =
  '<h3>Upcoming collections</h3><dl class="ibc-calendar-grid">' +
  ipswichEntry(11, 'December 2026', ['black:Black refuse bin']) +
  ipswichEntry(24, 'December 2026', ['food:Large food waste caddy', 'black:Black refuse bin', 'brown:Brown garden waste bin']) +
  ipswichEntry(31, 'December 2026', ['food:Large food waste caddy', 'green:Green-lidded recycling bin', 'blue:Blue recycling bin']) +
  ipswichEntry(7, 'January 2027', ['food:Large food waste caddy'], ['brown:Brown garden waste bin']) +
  '</dl>';

describe('Ipswich parsing', () => {
  it('reads the street list from the autocomplete attribute', () => {
    expect(parseIpswichStreetList(ipswichSearchPage)).toEqual(IPSWICH_STREETS);
    expect(parseIpswichStreetList('<html></html>')).toEqual([]);
  });

  it('reads section links from a results page', () => {
    expect(parseIpswichSections(ipswichResults)).toEqual([
      { path: 'weeks/10', label: 'Example Road: 1 to 21' },
      { path: 'weeks/11', label: 'Example Road: 23 and above' },
    ]);
  });

  it('keeps upcoming "to be collected" bins only, both recycling bins included', () => {
    const out = parseIpswichSchedule(ipswichSchedule, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'food', 'unknown'],
      ['2026-12-24', 'general', 'black'],
      ['2026-12-24', 'garden', 'brown'],
      ['2026-12-31', 'food', 'unknown'],
      ['2026-12-31', 'recycling', 'green'],
      ['2026-12-31', 'recycling', 'blue'],
      ['2027-01-07', 'food', 'unknown'],
    ]);
  });
});

describe('ipswichAdapter', () => {
  function stub() {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.startsWith('https://api.postcodes.io/')) return json({ result: { latitude: 52.05, longitude: 1.15 } });
      if (url.startsWith('https://photon.komoot.io/')) {
        return json({ features: [{ properties: { name: 'Example Road' } }, { properties: { name: 'Sample Street' } }, { properties: { name: 'Elsewhere Way' } }] });
      }
      if (url.endsWith('/bin-collection/') && method === 'GET') return new Response(ipswichSearchPage);
      if (url.endsWith('/bin-collection/') && method === 'POST') {
        const street = new URLSearchParams(String(init?.body)).get('street-name');
        if (street === 'Example Road') return new Response(ipswichResults);
        return new Response(null, { status: 302, headers: { location: '/bin-collection/weeks/12' } });
      }
      if (url.endsWith('/bin-collection/weeks/10')) return new Response(ipswichSchedule);
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('offers the street sections near the postcode', async () => {
    stub();
    const out = await ipswichAdapter.lookupAddresses('zz1 1zz');
    expect(out).toEqual([
      { uprn: 'weeks/10', display: 'Example Road: 1 to 21, Ipswich', postcode: PC },
      { uprn: 'weeks/11', display: 'Example Road: 23 and above, Ipswich', postcode: PC },
      { uprn: 'weeks/12', display: 'Sample Street, Ipswich', postcode: PC },
    ]);
  });

  it('reads the schedule for a section and rejects bad ids', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    stub();
    const out = await ipswichAdapter.getCollections({ uprn: 'weeks/10', display: 'x', postcode: PC });
    expect(out.length).toBe(7);
    await expect(ipswichAdapter.getCollections({ uprn: '../x', display: 'x', postcode: PC })).rejects.toThrow();
  });

  it('throws when the search page fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(ipswichAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});

// ── Tendring ─────────────────────────────────────────────────────────────────

const tendringAddresses = {
  integration: {
    transformed: {
      rows_data: {
        0: { uprn: '900000001', display: '1 Example Road, Testtown, ZZ1 1ZZ' },
        1: { uprn: '900000002', display: '2 Example Road, Testtown, ZZ1 1ZZ' },
        2: { uprn: '', display: 'Broken row' },
      },
    },
  },
};

const tendringRecord = {
  integration: {
    transformed: {
      rows_data: {
        0: {
          UPRN: '900000001',
          RefuseWeek: 'A', RefuseNextCol: '21/12/2026 00:00:00',
          DMRWeek: 'A', DMRNextCol: '21/12/2026 00:00:00',
          PaperWeek: 'B', PaperNextCol: '28/12/2026 00:00:00',
          FoodWeek: 'Weekly', FoodNextCol: '18/12/2026 00:00:00',
          GardenWeek: 'Brown', GardenNextCol: '16/12/2026 00:00:00',
          ActiveGardenCollection: '1',
        },
      },
    },
  },
};

describe('Tendring parsing', () => {
  it('parses addresses and skips rows without a UPRN', () => {
    expect(parseTendringAddresses(tendringAddresses, PC).map(a => a.uprn)).toEqual(['900000001', '900000002']);
  });

  it('keeps today and later, mapping each stream', () => {
    const out = parseTendringCollections(tendringRecord, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-18', 'food', 'unknown', 'weekly'],
      ['2026-12-21', 'general', 'black', 'fortnightly'],
      ['2026-12-21', 'recycling', 'red', 'fortnightly'],
      ['2026-12-28', 'recycling', 'green', 'fortnightly'],
    ]);
  });

  it('drops garden waste without an active subscription', () => {
    const row = { ...tendringRecord.integration.transformed.rows_data[0], GardenNextCol: '30/12/2026 00:00:00', ActiveGardenCollection: '0' };
    const out = parseTendringCollections({ integration: { transformed: { rows_data: [row] } } }, NOW);
    expect(out.some(c => c.bin_type === 'garden')).toBe(false);
  });
});

function stubFirmstep(addressBody: unknown, recordBody: unknown, addressId: string) {
  const bodies: unknown[] = [];
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/authapi/isauthenticated')) {
      return json({ 'auth-session': 'sid123' }, { headers: { 'set-cookie': 'AWSALB=abc; path=/' } });
    }
    if (url.includes('/apibroker/runLookup')) {
      expect(new URL(url).searchParams.get('sid')).toBe('sid123');
      bodies.push(JSON.parse(String(init?.body)));
      return json(new URL(url).searchParams.get('id') === addressId ? addressBody : recordBody);
    }
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return bodies;
}

describe('tendringAdapter', () => {
  it('looks up addresses and collections through the apibroker', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const bodies = stubFirmstep(tendringAddresses, tendringRecord, '5bacce91c0d86');
    const addresses = await tendringAdapter.lookupAddresses('zz11zz ');
    expect(addresses).toHaveLength(2);
    const out = await tendringAdapter.getCollections(addresses[0]);
    expect(out).toHaveLength(4);
    expect(bodies[0]).toEqual({ formValues: { 'Section 1': { postcode_search: { value: 'ZZ11ZZ' } } } });
    expect(bodies[1]).toMatchObject({ formValues: { 'Section 1': { uprn: { value: '900000001' } } } });
  });

  it('throws on a broker failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) =>
      String(input).includes('isauthenticated') ? json({ 'auth-session': 's' }) : new Response('err', { status: 500 })));
    await expect(tendringAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});

// ── Epping Forest ────────────────────────────────────────────────────────────

const eppingAddresses = {
  integration: {
    transformed: {
      rows_data: {
        0: { uprn: '900000011', display: 'Example House, Example Road, Testtown, ZZ1 1ZZ', postcode: PC },
        1: { uprn: '900000012', display: 'Sample Cottage, Example Road, Testtown, ZZ1 1ZZ', postcode: PC },
        2: { uprn: '900000012', display: 'Sample Cottage, Example Road, Testtown, ZZ1 1ZZ', postcode: PC },
      },
    },
  },
};

const eppingRecord = {
  integration: {
    transformed: {
      rows_data: {
        0: {
          GeneralWasteServiceNextCollection: '2026-12-24T00:00:00',
          RecyclingServiceNextCollection: '2027-01-02T00:00:00',
          FoodWasteServiceNextCollection: '2026-12-24T00:00:00',
          FoodGardenServiceNextCollection: '',
          GardenWasteServiceNextCollection: '0001-01-01T00:00:00',
          GlassServiceNextCollection: '2026-12-10T00:00:00',
        },
      },
    },
  },
};

describe('Epping Forest parsing', () => {
  it('parses and dedupes addresses', () => {
    expect(parseEppingAddresses(eppingAddresses, PC).map(a => a.uprn)).toEqual(['900000011', '900000012']);
  });

  it('keeps real upcoming dates only', () => {
    const out = parseEppingCollections(eppingRecord, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'general', 'black'],
      ['2026-12-24', 'food', 'brown'],
      ['2027-01-02', 'recycling', 'blue'],
    ]);
  });
});

describe('eppingForestAdapter', () => {
  it('looks up addresses and collections through the apibroker', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const bodies = stubFirmstep(eppingAddresses, eppingRecord, '603e231fa2367');
    const addresses = await eppingForestAdapter.lookupAddresses(PC);
    expect(addresses).toHaveLength(2);
    const out = await eppingForestAdapter.getCollections(addresses[1]);
    expect(out).toHaveLength(3);
    expect(bodies[0]).toEqual({ formValues: { 'Section 1': { search: { value: PC } } } });
    expect(bodies[1]).toEqual({ formValues: { 'Section 1': { LookupUPRN: { value: '900000012' } } } });
  });

  it('rejects a non-numeric UPRN', async () => {
    await expect(eppingForestAdapter.getCollections({ uprn: 'abc', display: 'x', postcode: PC })).rejects.toThrow();
  });
});

// ── Braintree ────────────────────────────────────────────────────────────────

const Q = 'qe15dda0155d237d1ea161004d1839e3369ed4831';
const token = (t: string) => `<input type="hidden" name="__token" value="${t}" />`;
const braintreeStart = `<form>${token('tok1')}<input type="hidden" name="page" id="page" value="5730"><input name="${Q}_0_0" value=""></form>`;
const braintreeSearch =
  `<form>${token('tok2')}<input type="hidden" name="page" id="page" value="5730">` +
  `<input name="${Q}_0_0" value="${PC}"><select class="form__select" id="${Q}_1_0" name="${Q}_1_0">` +
  `<option value="" selected="selected">Select...</option>` +
  `<option value="900000021" data-xfp="false">1 Example Road, Testtown, ZZ1 1ZZ</option>` +
  `<option value="900000022" data-xfp="false">2 Example Road, Testtown, ZZ1 1ZZ</option>` +
  `<option value="1" data-xfp="false">I cannot find my property</option>` +
  `</select></form>`;

function card(name: string, date: string): string {
  return `<div class="date_display" style="x"><img class="bin_image" src="x.png"><h3 style="y">${name}</h3><p>${date}</p></div>`;
}

const braintreeResult =
  `<form><div class="date_container">` +
  card('Non-recyclable waste<br>(grey bin)', '18/12/2026') +
  card('Outdoor<br>food caddy', '18/12/2026') +
  card('Garden bin<br>(green bin)', '') +
  card('Mixed recycling<br>(blue-lidded bin)', '18/12/2026') +
  card('Paper and card recycling<br>(red-lidded bin)', '04/01/2027') +
  card('Old stream', '01/12/2026') +
  `</div></form>`;

describe('Braintree parsing', () => {
  it('reads the token and the address options, minus the escape option', () => {
    expect(extractBraintreeToken(braintreeSearch)).toBe('tok2');
    const out = parseBraintreeAddresses(braintreeSearch, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000021', '900000022']);
    expect(out[0].display).toBe('1 Example Road, Testtown, ZZ1 1ZZ');
  });

  it('reads each stream card, skipping empty and past dates', () => {
    const out = parseBraintreeCollections(braintreeResult, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'general', 'grey'],
      ['2026-12-18', 'food', 'unknown'],
      ['2026-12-18', 'recycling', 'blue'],
      ['2027-01-04', 'recycling', 'red'],
    ]);
  });
});

describe('braintreeAdapter', () => {
  function stub(result = braintreeResult) {
    const posts: FormData[] = [];
    const fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        return new Response(braintreeStart, { headers: { 'set-cookie': 'PHPSESSID=abc; path=/' } });
      }
      const form = init?.body as FormData;
      posts.push(form);
      expect((init?.headers as Record<string, string>).Cookie).toContain('PHPSESSID=abc');
      return new Response(form.get('next') ? result : braintreeSearch);
    });
    vi.stubGlobal('fetch', fetchMock);
    return posts;
  }

  it('runs the postcode lookup', async () => {
    const posts = stub();
    const out = await braintreeAdapter.lookupAddresses('zz1 1zz');
    expect(out).toHaveLength(2);
    expect(posts[0].get('__token')).toBe('tok1');
    expect(posts[0].get(`${Q}_0_0`)).toBe(PC);
  });

  it('replays the form to reach the schedule', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const posts = stub();
    const out = await braintreeAdapter.getCollections({ uprn: '900000022', display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
    expect(posts[1].get('__token')).toBe('tok2');
    expect(posts[1].get(`${Q}_1_0`)).toBe('900000022');
  });

  it('throws when the result page has no schedule', async () => {
    stub('<form><h2>Out of Area</h2></form>');
    await expect(braintreeAdapter.getCollections({ uprn: '900000021', display: 'x', postcode: PC })).rejects.toThrow();
  });
});
