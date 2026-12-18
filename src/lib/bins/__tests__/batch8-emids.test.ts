// Synthetic tests for the batch 8 East Midlands adapters: Ashfield, Mansfield,
// Gedling and Erewash. fetch is faked; nothing leaves the process. Postcodes,
// UPRNs, record ids and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ashfieldAdapter,
  parseAshfieldAddresses,
  parseAshfieldCollections,
} from '../adapters/ashfield';
import {
  mansfieldAdapter,
  parseMansfieldAddresses,
  parseMansfieldCollections,
  parseMansfieldForm,
} from '../adapters/mansfield';
import {
  gedlingAdapter,
  parseGedlingAddresses,
  parseGedlingCollections,
  parseGedlingForm,
  WRITES_ON_LOOKUP as GEDLING_WRITES,
} from '../adapters/gedling';
import {
  erewashAdapter,
  parseErewashAddresses,
  parseErewashCollections,
  parseErewashForm,
} from '../adapters/erewash';
import { LookupBlockedError } from '../parsing';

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

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

function html(body: string, init: ResponseInit = {}): Response {
  return new Response(body, { status: 200, headers: { 'content-type': 'text/html' }, ...init });
}

const forbidden = () => vi.fn(async () => html('Forbidden', { status: 403 }));

// ── Ashfield ─────────────────────────────────────────────────────────────────

const ASH_SEARCH = {
  header: { totalresults: 3 },
  results: [
    { DPA: { UPRN: '900000000001', ADDRESS: '1, TEST STREET, TESTTOWN, ZZ1 1ZZ', POSTCODE: PC } },
    { DPA: { UPRN: '900000000002', ADDRESS: '2, TEST STREET, TESTTOWN, ZZ1 1ZZ', POSTCODE: PC } },
    { LPI: { UPRN: '900000000003' } },
  ],
};

const ASH_COLLECTIONS = {
  success: true,
  collections: [
    { service: 'Residual Waste Collection Service', round: '1Red', date: '10/12/2026 00:00:00' },
    { service: 'Residual Waste Collection Service', round: '1Red', date: '24/12/2026 00:00:00' },
    { service: 'Domestic Recycling Collection Service', round: '1Green', date: '31/12/2026 00:00:00' },
    { service: 'Domestic Glass Collection Service', round: '1Blue', date: '28/01/2027 00:00:00' },
  ],
};

describe('Ashfield', () => {
  it('reads addresses and trims the postcode', () => {
    const a = parseAshfieldAddresses(ASH_SEARCH, PC);
    expect(a.map(x => x.uprn)).toEqual(['900000000001', '900000000002']);
    expect(a[0].display).toBe('1, TEST STREET, TESTTOWN');
    expect(parseAshfieldAddresses({ header: { totalresults: 0 } }, PC)).toEqual([]);
    expect(() => parseAshfieldAddresses({ message: 'oops' }, PC)).toThrow();
  });

  it('keeps upcoming collections with lid colours', () => {
    const c = parseAshfieldCollections(ASH_COLLECTIONS, NOW);
    expect(c.map(x => [x.date, x.bin_type, x.colour])).toEqual([
      ['2026-12-24', 'general', 'red'],
      ['2026-12-31', 'recycling', 'green'],
      ['2027-01-28', 'glass', 'blue'],
    ]);
    expect(parseAshfieldCollections({ success: false, errorCode: '6', errorDescription: 'No results returned' }, NOW))
      .toEqual([]);
    expect(() => parseAshfieldCollections({ success: false, errorDescription: 'Server error' }, NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = String(url);
      if (u.endsWith('/api/address/search/ZZ11ZZ')) return new Response(JSON.stringify(ASH_SEARCH));
      // The endpoint sometimes wraps its JSON in a JSON string.
      if (u.endsWith('/api/address/collections/900000000001')) return json(JSON.stringify(ASH_COLLECTIONS));
      return html('not found', { status: 404 });
    }));
    const a = await ashfieldAdapter.lookupAddresses('zz1 1zz');
    expect(a).toHaveLength(2);
    expect(await ashfieldAdapter.getCollections(a[0])).toHaveLength(3);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(ashfieldAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on a server error instead of returning []', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html('oops', { status: 500 })));
    await expect(ashfieldAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});

// ── Mansfield ────────────────────────────────────────────────────────────────

const M_CALLBACK = '&#x7B;&quot;action&quot;&#x3A;&quot;ic&quot;,&quot;element&quot;&#x3A;&quot;qabc&quot;&#x7D;';
const M_FORM_FIELDS =
  '<input type="hidden" name="__token" value="tok1" />' +
  '<input type="hidden" name="page" value="1" />' +
  '<input class="form__field" type="text" name="qabc_0_0" id="qabc_0_0" value="">' +
  `<button type="submit" name="callback" value="${M_CALLBACK}">Find</button>` +
  '<button type="submit" name="next" value="Next">Next</button>';
const M_PAGE1 = `<html><form class="form form--block form--form-builder" method="post">${M_FORM_FIELDS}</form></html>`;
const M_PAGE2 =
  `<html><form class="form form--block form--form-builder" method="post">${M_FORM_FIELDS}` +
  '<select name="qabc_1_0" id="qabc_1_0">' +
  '<option value="" selected="selected">Please choose...</option>' +
  '<option value="900000000011" data-xfp="false">1 Test Street, Testtown, ZZ1 1ZZ</option>' +
  '<option value="900000000012" data-xfp="false">2 Test Street, Testtown, ZZ1 1ZZ</option>' +
  '<option value="0">My address was not found</option>' +
  '</select></form></html>';

const M_API = {
  Collections: [
    { Service: 'General Waste Collection Service', Round: 'GEN1', Day: 'Monday', Date: '14/12/2026 00:00:00' },
    { Service: 'Recycling Waste Collection Service', Round: 'REC1', Day: 'Monday', Date: '21/12/2026 00:00:00' },
    { Service: 'General Waste Collection Service', Round: 'GEN1', Day: 'Monday', Date: '28/12/2026 00:00:00' },
    { Service: 'Glass Waste Collection Service', Round: 'GL1', Day: 'Friday', Date: '22/01/2027 00:00:00' },
  ],
};

describe('Mansfield', () => {
  it('reads the form and the address options', () => {
    const f = parseMansfieldForm(M_PAGE1);
    expect(f.postcodeField).toBe('qabc_0_0');
    expect(f.fields.__token).toBe('tok1');
    expect(JSON.parse(f.callback)).toEqual({ action: 'ic', element: 'qabc' });
    expect(() => parseMansfieldForm('<html></html>')).toThrow();

    const a = parseMansfieldAddresses(M_PAGE2, PC);
    expect(a.map(x => [x.uprn, x.display])).toEqual([
      ['900000000011', '1 Test Street, Testtown'],
      ['900000000012', '2 Test Street, Testtown'],
    ]);
    expect(parseMansfieldAddresses(M_PAGE1, PC)).toEqual([]);
    expect(() => parseMansfieldAddresses('<html>error</html>', PC)).toThrow();
  });

  it('keeps upcoming collections with bin colours', () => {
    const c = parseMansfieldCollections(M_API, NOW);
    expect(c.map(x => [x.date, x.bin_type, x.colour])).toEqual([
      ['2026-12-21', 'recycling', 'blue'],
      ['2026-12-28', 'general', 'green'],
      ['2027-01-22', 'glass', 'unknown'],
    ]);
    expect(() => parseMansfieldCollections({ error: 'x' }, NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u === 'https://www.mansfield.gov.uk/xfp/form/1339') {
        if (init?.method === 'POST') {
          const body = new URLSearchParams(String(init.body));
          expect(body.get('qabc_0_0')).toBe(PC);
          expect(body.get('__token')).toBe('tok1');
          expect(new Headers(init.headers).get('cookie')).toContain('sess=1');
          return html(M_PAGE2);
        }
        return html(M_PAGE1, { headers: { 'set-cookie': 'sess=1; path=/' } });
      }
      if (u.includes('GetCollectionByUPRNAndDatePlus') && u.includes('UPRN=900000000011')) {
        expect(u).toContain('ColFromDate=2026-12-18');
        return json(M_API);
      }
      return html('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await mansfieldAdapter.lookupAddresses('zz1 1zz');
    expect(a).toHaveLength(2);
    expect(await mansfieldAdapter.getCollections(a[0])).toHaveLength(3);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(mansfieldAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Gedling ──────────────────────────────────────────────────────────────────

const G_SHELL =
  "<html><script>var CSRF = 'csrf1'; var AJAX_URL = '/w/ajax?webpage_subpage_id=PAG1&webpage_token=t1';</script></html>";
const G_PARAMS = JSON.stringify({ settings: { a: 1 }, levels: [{ b: 2 }], display_limit: 50, presenter_settings: {} })
  .replace(/"/g, '&quot;');
const G_FORM_HTML =
  '<form class="page_widget_group" data-submit_destination="/w/display"><input type="hidden" name="form_check" value="x" /></form>' +
  '<form class="page_widget_group" data-submit_destination="/w/webpage/bin-collections?webpage_subpage_id=PAG1&amp;webpage_token=t1">' +
  '<input type="hidden" name="form_check" value="fc1" />' +
  '<input type="hidden" name="submission_token" value="st1" />' +
  `<div data-instance_name="system_presenter_input_relation_path_type_ahead" data-params="${G_PARAMS}"></div>` +
  '<input class="col-form-value required relation_path_value" type="text" value="" name="payload[P][W][F]" />' +
  '<input type="submit" name="payload[P][W][S]" value="View collection days">' +
  '</form>';
const G_RESULTS =
  '<ul class="result_list"><li data-id="1001" aria-label="1 Test Street, Testtown, ZZ1 1ZZ"></li>' +
  '<li data-id="1002" aria-label="2 Test Street, Testtown, ZZ1 1ZZ"></li></ul>';

function gRow(service: string, date: string): string {
  return (
    '<tr class="page_fragment_collection" data-record_id="5">' +
    `<td><div class="page_fragment readonly" data-current_value="${service}"></div></td>` +
    `<td><div class="page_fragment readonly" data-current_value="${date}"><span>x</span></div></td></tr>`
  );
}
const G_DETAILS =
  '<h2>Next collections</h2><table><tbody>' +
  gRow('Glass Collection Service', '17/12/2026') +
  gRow('Recycling Collection Service', '18/12/2026') +
  gRow('General Collection Service', '24/12/2026') +
  '</tbody></table>';

describe('Gedling', () => {
  it('never passes trade rounds to a household, even if the bins have familiar names',()=>{
    const trade = gRow('Trade Recycling','21/12/2026') + gRow('Trade Food Waste','24/12/2026')
      + gRow('Trade General Waste','24/12/2026') + gRow('Commercial Glass','05/01/2027');
    expect(parseGedlingCollections(trade,NOW)).toEqual([]);
    expect(parseGedlingCollections(trade+G_DETAILS,NOW)).toEqual(parseGedlingCollections(G_DETAILS,NOW));
  });

  it('keeps different streams on the same holiday collection day and ignores the undated header',()=>{
    const rows=parseGedlingCollections('<tr class="page_fragment_collection"><th>Next collections</th></tr>'
      +gRow('Glass Collection Service','24/12/2026')+gRow('General Collection Service','24/12/2026')
      +gRow('General Collection Service','24/12/2026')+gRow('Recycling Collection Service','05/01/2027'),NOW);
    expect(rows.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
      ['2026-12-24','glass','council'],['2026-12-24','general','council'],['2027-01-05','recycling','council'],
    ]);
  });

  it('flags that schedule lookups write on the council side', () => {
    expect(GEDLING_WRITES).toBe(true);
  });

  it('reads the address form that holds the type-ahead', () => {
    const f = parseGedlingForm(G_FORM_HTML);
    expect(f.fields.form_check).toBe('fc1');
    expect(f.valueField).toBe('payload[P][W][F]');
    expect(f.submitUrl).toBe('/w/webpage/bin-collections?webpage_subpage_id=PAG1&webpage_token=t1');
    expect(f.typeAhead.display_limit).toBe(50);
    expect(() => parseGedlingForm('<form></form>')).toThrow();
  });

  it('reads addresses and collections', () => {
    const a = parseGedlingAddresses(G_RESULTS, PC);
    expect(a.map(x => [x.uprn, x.display])).toEqual([
      ['1001', '1 Test Street, Testtown'],
      ['1002', '2 Test Street, Testtown'],
    ]);
    expect(parseGedlingAddresses('<div class="type_ahead_hint">No results</div>', PC)).toEqual([]);
    expect(() => parseGedlingAddresses('<html>Error</html>', PC)).toThrow();

    const c = parseGedlingCollections(G_DETAILS, NOW);
    expect(c.map(x => [x.date, x.bin_type])).toEqual([
      ['2026-12-18', 'recycling'],
      ['2026-12-24', 'general'],
    ]);
    expect(parseGedlingCollections('<h2>Next collections</h2>', NOW)).toEqual([]);
    expect(() => parseGedlingCollections('<html>oops</html>', NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      const body = new URLSearchParams(String(init?.body ?? ''));
      calls.push(`${init?.method ?? 'GET'} ${u.replace('https://waste.digital.gedling.gov.uk', '')}`);
      if (init?.method !== 'POST') return html(G_SHELL, { headers: { 'set-cookie': 'sess=1; path=/' } });
      expect(body.get('form_check_ajax')).toBe('csrf1');
      if (u.includes('ajax_action=html_get_type_ahead_results')) {
        expect(body.get('search_string')).toBe(PC);
        expect(body.get('context_page_id')).toBe('PAG1');
        return html(G_RESULTS);
      }
      if (u.includes('bin-collections-4-weeks')) return json({ data: G_DETAILS });
      if (body.get('submission_token') === 'st1') {
        expect(body.get('payload[P][W][F]')).toBe('1001');
        return json({ status: 'redirect', redirect_url: '/w/webpage/bin-collections-4-weeks?id=1' });
      }
      return json({ data: G_FORM_HTML });
    }));
    const a = await gedlingAdapter.lookupAddresses(PC);
    expect(a).toHaveLength(2);
    expect(await gedlingAdapter.getCollections(a[0])).toHaveLength(2);
    expect(calls.some(c => c.includes('bin-collections-4-weeks'))).toBe(true);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(gedlingAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Erewash ──────────────────────────────────────────────────────────────────

const E_FORM =
  '<form data-drupal-selector="bbd-whitespace-bbd-whitespace-address-search" id="bbd-whitespace-bbd-whitespace-address-search">' +
  '<input type="text" name="postcode" value="" />' +
  '<input type="hidden" name="link_uri" value="entity:node/1" />' +
  '<input type="hidden" name="form_build_id" value="form-abc" />' +
  '<input type="hidden" name="form_id" value="bbd_whitespace_bbd_whitespace_address_search" />' +
  '<input type="submit" name="op" value="Look up address" /></form>';

const E_ADDRESSES = [
  { command: 'settings', settings: {} },
  {
    command: 'insert',
    data:
      E_FORM.replace('</form>', '') +
      '<select data-drupal-selector="edit-addresses" name="addresses">' +
      '<option value="0" selected="selected">Select address</option>' +
      '<option value="900000000021">1 Test Street, Testtown, ZZ1 1ZZ</option>' +
      '<option value="900000000022">2 Test Street, Testtown, ZZ1 1ZZ</option>' +
      '</select></form>',
  },
];

const E_CALENDAR = [
  {
    command: 'settings',
    settings: {
      collection_dates: {
        '12_2026': [
          { date: '2026-12-07', service: 'Food Collection Service' },
          { date: '2026-12-19', service: 'Food Collection Service' },
          { date: '2026-12-19', service: 'Recycling Collection Service' },
          { date: '2026-12-28', service: 'Domestic Waste Collection Service' },
        ],
        '1_2027': [{ date: '2027-01-04', service: 'Garden Waste Collection Service' }],
      },
    },
  },
];

describe('Erewash', () => {
  it('reads the form, addresses and collections', () => {
    expect(parseErewashForm(`<html>${E_FORM}</html>`).form_build_id).toBe('form-abc');
    expect(() => parseErewashForm('<html></html>')).toThrow();

    const a = parseErewashAddresses(E_ADDRESSES, PC);
    expect(a.map(x => [x.uprn, x.display])).toEqual([
      ['900000000021', '1 Test Street, Testtown'],
      ['900000000022', '2 Test Street, Testtown'],
    ]);
    expect(parseErewashAddresses([{ command: 'insert', data: E_FORM }], PC)).toEqual([]);
    expect(() => parseErewashAddresses({ error: 1 }, PC)).toThrow();

    const c = parseErewashCollections(E_CALENDAR, NOW);
    expect(c.map(x => [x.date, x.bin_type, x.colour, x.frequency])).toEqual([
      ['2026-12-19', 'food', 'unknown', 'weekly'],
      ['2026-12-19', 'recycling', 'blue', 'fortnightly'],
      ['2026-12-28', 'general', 'black', 'fortnightly'],
      ['2027-01-04', 'garden', 'brown', 'fortnightly'],
    ]);
    expect(() => parseErewashCollections([{ command: 'settings', settings: {} }], NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u === 'https://www.erewash.gov.uk/bins-and-recycling/when-my-bin-day') return html(`<html>${E_FORM}</html>`);
      if (u.includes('ajax_form=1') && init?.method === 'POST') {
        const body = new URLSearchParams(String(init.body));
        expect(body.get('postcode')).toBe(PC);
        expect(body.get('form_build_id')).toBe('form-abc');
        expect(body.get('_triggering_element_name')).toBe('postcode');
        return json(E_ADDRESSES);
      }
      if (u.endsWith('one-year-collection-dates-without-christmas?uprn=900000000021')) return json(E_CALENDAR);
      return html('not found', { status: 404 });
    }));
    const a = await erewashAdapter.lookupAddresses('zz1 1zz');
    expect(a).toHaveLength(2);
    expect(await erewashAdapter.getCollections(a[0])).toHaveLength(4);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(erewashAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
