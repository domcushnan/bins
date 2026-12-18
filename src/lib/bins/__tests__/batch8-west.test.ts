// Synthetic tests for the Cheltenham, Stroud, Tewkesbury and Wyre Forest
// adapters. fetch is faked; nothing leaves the process. Postcode, ids and
// addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  WRITES_ON_LOOKUP as CHELTENHAM_WRITES,
  cheltenhamAdapter,
  findTriggerLink,
  parseCheltenhamAddresses,
  parseCheltenhamCollections,
  parseCheltenhamPageState,
} from '../adapters/cheltenham';
import { parseStroudAddressPage, parseStroudCollections, stroudAdapter } from '../adapters/stroud';
import {
  parseTewkesburyAddresses,
  parseTewkesburyCollections,
  tewkesburyAdapter,
} from '../adapters/tewkesbury';
import {
  parseWyreForestAddresses,
  parseWyreForestCollections,
  wyreForestAdapter,
} from '../adapters/wyre-forest';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function forbidden() {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
}

// ── Cheltenham ───────────────────────────────────────────────────────────────

const CH_KEY = 'C_abc123';
const CH_PAGE =
  "<script>var CSRF = 'c5f1';</script>" +
  '<a href="/w/webpage/collection-lookup?webpage_subpage_id=PAG0000686GBCNH1&amp;webpage_token=feed01">x</a>' +
  '<form><input type="hidden" name="form_check" value="aa11" />' +
  '<input type="hidden" name="submission_token" value="bb22" />' +
  `<div data-input_name="payload[PAG0000686GBCNH1][PWG0002596GBCNH1][PCL0005127GBCNH1][search][${CH_KEY}]"></div></form>`;

const CH_PROPERTY =
  '<table><tr data-base_object_id="OBJ0000008GBCNF1" data-record_id="12345"><td>' +
  '<a href="/w/webpage/collection-lookup?do_action=trigger_event&amp;form_check=ff&amp;action_record_id=12345&amp;event_to_trigger=EVE0001143GBCNH1&amp;webpage_token=ee">Search for bin collection dates</a>' +
  '</td></tr></table><div data-base_object_id="OBJ0000370GBCNH1"></div>';

function chRow(name: string, type: string, last: string, next: string): string {
  return (
    '<tr class="page_fragment_collection" data-base_object_id="OBJ0000370GBCNH1" data-record_id="1">' +
    `<td><div data-fragment_id="PCF0019702GBCNH1" class="page_fragment readonly" data-current_value="${name}"></div></td>` +
    `<td><div data-fragment_id="PCF0019703GBCNH1" class="page_fragment readonly" data-current_value="${type}"></div></td>` +
    `<td><div data-fragment_id="PCF0019809GBCNH1" class="page_fragment readonly" data-current_value="${last}"></div></td>` +
    `<td><div data-fragment_id="PCF0019810GBCNH1" class="page_fragment readonly" data-current_value="${next}"></div></td>` +
    '</tr>'
  );
}

const CH_RESULTS =
  CH_PROPERTY +
  '<table><thead><tr data-base_object_id="OBJ0000370GBCNH1" class="headings"><th>Container Name</th></tr></thead><tbody>' +
  chRow(' 180 Litre Refuse', 'Refuse bin', '04/12/2026', '18/12/2026') +
  chRow('Blue Bag (Cardboard)', 'Blue cardboard bag', '11/12/2026', '24/12/2026') +
  chRow('44 Litre Green Box', 'Green recycling box', '11/12/2026', '24/12/2026') +
  chRow('23 Litre Food', 'Food caddy', '04/12/2026', '11/12/2026') +
  chRow('Garden Plastic Bag (Flexcollect)', 'Plastic bags and wrapping', '11/12/2026', '24/12/2026') +
  chRow('240 Litre Garden', 'Garden waste bin', '04/12/2026', '01/01/2027') +
  '</tbody></table>';

describe('Cheltenham parsing', () => {
  it('reads the form state from the page', () => {
    expect(parseCheltenhamPageState(CH_PAGE)).toEqual({
      csrf: 'c5f1',
      webpageToken: 'feed01',
      formCheck: 'aa11',
      submissionToken: 'bb22',
      collectionKey: CH_KEY,
    });
    expect(() => parseCheltenhamPageState('<html></html>')).toThrow(/unexpected lookup page/);
  });

  it('turns search options into addresses and treats "No Addresses Found" as empty', () => {
    const json = {
      result: 'success',
      response: { text: 2, options: [{ id: '12345', summary_address: '1 Example Road, Testtown' }, { id: '12346', summary_address: '2 Example Road' }] },
    };
    expect(parseCheltenhamAddresses(json, PC)).toEqual([
      { uprn: '12345', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '12346', display: '2 Example Road', postcode: PC },
    ]);
    expect(parseCheltenhamAddresses({ result: 'success', response: { text: 0, options: [{ id: '', summary_address: 'No Addresses Found' }] } }, PC)).toEqual([]);
    expect(() => parseCheltenhamAddresses({ result: 'error' }, PC)).toThrow();
  });

  it('finds the trigger link for the selected record only', () => {
    const link = findTriggerLink(CH_PROPERTY, '12345');
    expect(link).toContain('action_record_id=12345');
    expect(link).toContain('event_to_trigger=EVE0001143GBCNH1');
    expect(findTriggerLink(CH_PROPERTY, '99999')).toBeNull();
  });

  it('reads container rows, keeps future dates and merges same-day recycling', () => {
    const out = parseCheltenhamCollections(CH_RESULTS, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-18', 'general'],
      ['2026-12-24', 'recycling'],
      ['2027-01-01', 'garden'],
    ]);
    const recycling = out.find(c => c.bin_type === 'recycling')!;
    expect(recycling.notes).toBe('Blue cardboard bag / Green recycling box / Plastic bags and wrapping');
    expect(recycling.colour).toBe('blue');
  });

  it('throws on a page without the container table', () => {
    expect(() => parseCheltenhamCollections('<html></html>', NOW)).toThrow(/no container table/);
  });

  it('flags that a schedule lookup writes on the council side', () => {
    expect(CHELTENHAM_WRITES).toBe(true);
  });
});

describe('cheltenhamAdapter', () => {
  it('looks up addresses through the search event', async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if ((init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ status: 'success', data: CH_PAGE }), { status: 200 });
      expect(url).toContain('widget_action=fragment_action');
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('code_action')).toBe('search');
      expect(JSON.parse(body.get('code_params')!)).toEqual({ search_item: PC });
      expect(body.get('form_check_ajax')).toBe('c5f1');
      return new Response(JSON.stringify({ result: 'success', response: { text: 1, options: [{ id: '12345', summary_address: '1 Example Road' }] } }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await cheltenhamAdapter.lookupAddresses('zz1  1zz');
    expect(out).toEqual([{ uprn: '12345', display: '1 Example Road', postcode: PC }]);
  });

  it('submits, triggers the refresh, then reads the containers', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const calls: string[] = [];
    let submits = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url.includes('do_action=trigger_event') ? 'trigger' : 'page'}`);
      if (method === 'POST') {
        const body = new URLSearchParams(String(init?.body));
        const key = `payload[PAG0000686GBCNH1][PWG0002596GBCNH1][PCL0005127GBCNH1][search][${CH_KEY}][PCF0019732GBCNH1]`;
        expect(body.get(key)).toBe('12345');
        expect(body.get('submission_token')).toBe('bb22');
        submits++;
        return new Response(JSON.stringify({ status: 'success', data: submits === 1 ? CH_PROPERTY : CH_RESULTS }), { status: 200 });
      }
      if (url.includes('do_action=trigger_event')) return new Response(null, { status: 302, headers: { location: '/w/webpage/collection-lookup' } });
      return new Response(JSON.stringify({ status: 'success', data: CH_PAGE }), { status: 200 });
    }));
    const out = await cheltenhamAdapter.getCollections({ uprn: '12345', display: 'x', postcode: PC });
    expect(calls).toEqual(['GET page', 'POST page', 'GET trigger', 'GET page', 'POST page']);
    expect(out.map(c => c.bin_type)).toEqual(['general', 'recycling', 'garden']);
  });

  it('rejects when the address lookup gets a 403', async () => {
    forbidden();
    await expect(cheltenhamAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Stroud ───────────────────────────────────────────────────────────────────

const ST_HOUSE =
  '<h3>Next rubbish collection date</h3><p><strong id="nextRubbishDateContainer">Wednesday 30 December 2026</strong></p>' +
  '<h3>Next recycling collection date</h3><p><strong id="nextRecyclingDateContainer">Wednesday 23 December 2026</strong></p>' +
  '<h3>Food waste collection</h3><p><strong>Same days as refuse &amp; recycling collections</strong></p>' +
  '<div id="gardenWasteDay"> <strong>Garden Waste collections are now complete for 2026.</strong><br></div>';

describe('Stroud parsing', () => {
  it('reads an address page and its page count', () => {
    const json = {
      pages: 1,
      addressList: [
        { uprn: '900000001', address: '1 Example Road, Testtown', postcode: PC },
        { uprn: 'x', address: 'bad' },
      ],
    };
    expect(parseStroudAddressPage(json, PC)).toEqual({
      addresses: [{ uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC }],
      pages: 1,
    });
    expect(() => parseStroudAddressPage({}, PC)).toThrow();
  });

  it('reads rubbish and recycling dates, with food on both', () => {
    const out = parseStroudCollections(ST_HOUSE, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-23', 'recycling'],
      ['2026-12-23', 'food'],
      ['2026-12-30', 'general'],
      ['2026-12-30', 'food'],
    ]);
  });

  it('includes a garden date when one is shown, and drops past dates', () => {
    const html = ST_HOUSE.replace('Garden Waste collections are now complete for 2026.', 'Next collection Friday 8 January 2027')
      .replace('Wednesday 23 December 2026', 'Wednesday 16 December 2026');
    const out = parseStroudCollections(html, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-30', 'general'],
      ['2026-12-30', 'food'],
      ['2027-01-08', 'garden'],
    ]);
  });

  it('throws when the bins panel is missing', () => {
    expect(() => parseStroudCollections('<html></html>', NOW)).toThrow(/no bins panel/);
  });
});

describe('stroudAdapter', () => {
  it('walks every address page', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const page = new URL(String(input)).searchParams.get('page');
      const n = page === '0' ? 1 : 2;
      return new Response(JSON.stringify({ pages: 1, addressList: [{ uprn: `90000000${n}`, address: `${n} Example Road`, postcode: PC }] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await stroudAdapter.lookupAddresses(PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns [] when no addresses match', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ pages: 0, addressList: [] }), { status: 200 })));
    expect(await stroudAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('rejects when the address lookup gets a 403', async () => {
    forbidden();
    await expect(stroudAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Tewkesbury ───────────────────────────────────────────────────────────────

describe('Tewkesbury parsing', () => {
  it('turns properties into addresses', () => {
    const json = { status: 200, body: [{ uprn: 900000001, fullAddress: '1 Example Road, Testtown', propertyPostcode: PC, propertyNumber: 1 }] };
    expect(parseTewkesburyAddresses(json, PC)).toEqual([{ uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC }]);
    expect(parseTewkesburyAddresses({ status: 200, body: [] }, PC)).toEqual([]);
    expect(() => parseTewkesburyAddresses({ message: 'oops' }, PC)).toThrow();
  });

  it('reads the next date per stream in London time and drops past ones', () => {
    const json = {
      food: { nextCollectionDate: '2026-12-23T02:00:00.000Z', roundInformation: 'ThuW' },
      recycling: { nextCollectionDate: '2026-12-23T02:00:00.000Z', roundInformation: 'Thu1' },
      refuse: { nextCollectionDate: '2026-12-30T23:30:00.000Z', roundInformation: 'Thu2' },
      garden: { nextCollectionDate: '2026-12-10T00:00:00.000Z' },
    };
    const out = parseTewkesburyCollections(json, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'recycling', 'blue'],
      ['2026-12-23', 'food', 'green'],
      ['2026-12-30', 'general', 'green'],
    ]);
    expect(() => parseTewkesburyCollections({ error: 'x' }, NOW)).toThrow();
  });
});

describe('tewkesburyAdapter', () => {
  it('rejects when the address lookup gets a 403', async () => {
    forbidden();
    await expect(tewkesburyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('calls the rounds endpoint with the UPRN', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ refuse: { nextCollectionDate: '2026-12-24T00:00:00.000Z' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await tewkesburyAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/\/incab\/rounds\/900000001\/next-collection$/);
    expect(out).toEqual([{ bin_type: 'general', date: '2026-12-24', colour: 'green', frequency: 'unknown', notes: 'Green refuse bin' }]);
  });
});

// ── Wyre Forest ──────────────────────────────────────────────────────────────

const WF_TOKEN = '<input name="__RequestVerificationToken" type="hidden" value="tok1" />';
const WF_START = `<form method="post" action="/wastecollections/Home/LookupPostcode"><input name="Postcode" />${WF_TOKEN}</form>`;
const WF_LIST =
  `<form method="post" action="/wastecollections/Home/GetCollections"><input type="hidden" name="Postcode" value="${PC}" />` +
  '<select name="SelectedUprn" id="addressSelect" required size="6">' +
  '<option value="">Choose an address</option>' +
  '<option value="900000001" data-search="x">1, EXAMPLE ROAD, ZZ1 1ZZ</option>' +
  '<option value="900000002" data-search="x">2, EXAMPLE ROAD, ZZ1 1ZZ</option>' +
  `</select>${WF_TOKEN}</form>`;
const WF_NONE = `${WF_START}<div class="alert alert-error">API error: No results returned</div>`;
const WF_COLLECTIONS =
  `${WF_LIST}<h2>Upcoming bin collections</h2><div class="collections-grid">` +
  '<div class="collection-tile"><div class="collection-detail"><h3 class="service-name">Recycling</h3>' +
  '<p class="detail-row next-collection"><span class="label">Next collection</span><span class="value highlight">Tuesday, 29 December 2026</span></p></div></div>' +
  '<div class="collection-tile"><div class="collection-detail"><h3 class="service-name">Rubbish</h3>' +
  '<p class="detail-row next-collection"><span class="label">Next collection</span><span class="value highlight">Tuesday, 22 December 2026</span></p></div></div>' +
  '<div class="collection-tile"><div class="collection-detail"><h3 class="service-name">Garden Waste</h3>' +
  '<p class="detail-row next-collection"><span class="label">Next collection</span><span class="value highlight">Tuesday, 15 December 2026</span></p></div></div>' +
  '</div>';

describe('Wyre Forest parsing', () => {
  it('recognises the council no-results response for a selected property', () => {
    expect(parseWyreForestCollections(WF_NONE, NOW)).toEqual([]);
  });
  it('reads the address list', () => {
    expect(parseWyreForestAddresses(WF_LIST, PC)).toEqual([
      { uprn: '900000001', display: '1, EXAMPLE ROAD, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000002', display: '2, EXAMPLE ROAD, ZZ1 1ZZ', postcode: PC },
    ]);
  });

  it('treats "No results returned" as empty and other pages as errors', () => {
    expect(parseWyreForestAddresses(WF_NONE, PC)).toEqual([]);
    expect(() => parseWyreForestAddresses('<div class="alert alert-error">API error: timeout</div>', PC)).toThrow();
    expect(() => parseWyreForestAddresses('<html></html>', PC)).toThrow(/no address list/);
  });

  it('reads one date per tile and drops past dates', () => {
    expect(parseWyreForestCollections(WF_COLLECTIONS, NOW).map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'general'],
      ['2026-12-29', 'recycling'],
    ]);
    expect(() => parseWyreForestCollections('<html></html>', NOW)).toThrow();
  });
});

describe('wyreForestAdapter', () => {
  function stub(second: string) {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${new URL(url).pathname}`);
      if (method === 'POST') {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('__RequestVerificationToken')).toBe('tok1');
        expect(body.get('Postcode')).toBe(PC);
        expect((init?.headers as Record<string, string>).Cookie).toContain('af=1');
        return new Response(second, { status: 200 });
      }
      return new Response(WF_START, { status: 200, headers: { 'set-cookie': 'af=1; path=/wastecollections' } });
    }));
    return calls;
  }

  it('looks up addresses with the antiforgery token', async () => {
    const calls = stub(WF_LIST);
    const out = await wyreForestAdapter.lookupAddresses('zz1 1zz');
    expect(out).toHaveLength(2);
    expect(calls).toEqual(['GET /wastecollections', 'POST /wastecollections/Home/LookupPostcode']);
  });

  it('fetches collections for a UPRN', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const calls = stub(WF_COLLECTIONS);
    const out = await wyreForestAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(calls).toEqual(['GET /wastecollections', 'POST /wastecollections/Home/GetCollections']);
    expect(out.map(c => c.bin_type)).toEqual(['general', 'recycling']);
  });

  it('rejects when the address lookup gets a 403', async () => {
    forbidden();
    await expect(wyreForestAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
