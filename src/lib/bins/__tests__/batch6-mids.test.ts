// Synthetic tests for the batch 6 "mids" adapters: South Kesteven, Stafford,
// Wychavon and North Hertfordshire. fetch is faked; nothing leaves the
// process. Postcodes, UPRNs, record ids and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseSouthKestevenAddresses,
  parseSouthKestevenCollections,
  readSouthKestevenForm,
  southKestevenAdapter,
} from '../adapters/south-kesteven';
import { parseStaffordCollections, parseStaffordSearch, staffordAdapter } from '../adapters/stafford';
import { parseWychavonAddresses, parseWychavonCollections, wychavonAdapter } from '../adapters/wychavon';
import {
  flattenParams,
  northHertfordshireAdapter,
  parseNorthHertsCollections,
  parseNorthHertsForm,
  parseNorthHertsResults,
} from '../adapters/north-hertfordshire';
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

// ── South Kesteven ───────────────────────────────────────────────────────────

const SK_LOOKUP = {
  U900000000001: '1 Test Street, Testtown, ZZ1 1ZZ',
  U900000000002: '2 Test Street, Testtown, ZZ1 1ZZ',
};

const SK_FORM = `<form class="navbar-form" action="/search"><input type="text" name="s"></form>
<form id="edit-item" method="post" action="/RenderForm">
<input name="__RequestVerificationToken" type="hidden" value="tok&amp;1" />
<input type="hidden" name="FormGuid" value="00000000-0000-0000-0000-000000000000" id="form-guid" />
<input type="hidden" name="ObjectTemplateID" value="213" />
<input type="hidden" name="Trigger" id="form-trigger" />
<input type="hidden" name="CurrentSectionID" id="current-section-id" value="488" />
<input name="FF5265" type="hidden" id="FF5265" />
<input name="FF5265-text" type="text" class="address-lookup-text form-control" id="FF5265-text" />
</form>`;

const SK_RESULT = `<h1 class='Alloy-head'>Your Collections</h1>
<div class='Alloy-container'>
<h2 class='Alloy-table-head'>Week commencing: 14/Dec</h2>
<table class='Alloy-table'>
<tr class='Alloy-table-row'><td class='Alloy-table-col'>Thursday 17 December, 2026</td><td class='Alloy-table-col'>240 Litre Refuse</td><td class='Alloy-table-col'><img src='x.png'/></td></tr>
<tr class='Alloy-table-row'><td class='Alloy-table-col'>Friday 18 December, 2026</td><td class='Alloy-table-col'>GREEN</td><td class='Alloy-table-col'></td></tr>
</table>
<h2 class='Alloy-table-head'>Week commencing: 21/Dec</h2>
<table class='Alloy-table'>
<tr class='Alloy-table-row'><td class='Alloy-table-col'>Wednesday 23 December, 2026</td><td class='Alloy-table-col'>240 Litre Recycling</td><td class='Alloy-table-col'></td></tr>
<tr class='Alloy-table-row'><td class='Alloy-table-col'>Wednesday 23 December, 2026</td><td class='Alloy-table-col'>23lt Food Caddy</td><td class='Alloy-table-col'></td></tr>
<tr class='Alloy-table-row'><td class='Alloy-table-col'>Thursday 07 January, 2027</td><td class='Alloy-table-col'>240 Litre Paper and Card</td><td class='Alloy-table-col'></td></tr>
</table></div>`;

describe('South Kesteven', () => {
  it('reads U-prefixed UPRN keys from the address lookup', () => {
    const a = parseSouthKestevenAddresses(SK_LOOKUP, PC);
    expect(a).toEqual([
      { uprn: '900000000001', display: '1 Test Street, Testtown, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000000002', display: '2 Test Street, Testtown, ZZ1 1ZZ', postcode: PC },
    ]);
    expect(parseSouthKestevenAddresses({}, PC)).toEqual([]);
    expect(() => parseSouthKestevenAddresses([], PC)).toThrow();
  });

  it('reads only the collection form fields', () => {
    const f = readSouthKestevenForm(SK_FORM);
    expect(f.__RequestVerificationToken).toBe('tok&1');
    expect(f.s).toBeUndefined();
    expect(() => readSouthKestevenForm('<html></html>')).toThrow();
  });

  it('parses rows, drops past dates and maps bin names', () => {
    const c = parseSouthKestevenCollections(SK_RESULT, NOW);
    expect(c.map(x => [x.date, x.bin_type, x.colour])).toEqual([
      ['2026-12-18', 'garden', 'green'],
      ['2026-12-23', 'recycling', 'silver'],
      ['2026-12-23', 'food', 'grey'],
      ['2027-01-07', 'recycling', 'purple'],
    ]);
  });

  it('returns [] for a property with no rounds and throws on other pages', () => {
    expect(parseSouthKestevenCollections("<h1 class='Alloy-head'>Your Collections</h1>", NOW)).toEqual([]);
    expect(() => parseSouthKestevenCollections('<html>error</html>', NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/core/addresslookup')) return json(SK_LOOKUP);
      if (u.includes('/renderform?')) {
        return html(SK_FORM, { headers: { 'set-cookie': '__RequestVerificationToken=c1; path=/' } });
      }
      if (u.endsWith('/renderform/Form')) {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('FF5265')).toBe('U900000000001');
        expect(body.get('Trigger')).toBe('submit');
        expect((init?.headers as Record<string, string>).Cookie).toContain('__RequestVerificationToken=c1');
        return html(SK_RESULT);
      }
      return html('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await southKestevenAdapter.lookupAddresses('zz1 1zz');
    expect(a).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0][1]?.body)).toContain('query=ZZ1+1ZZ');
    expect(await southKestevenAdapter.getCollections(a[0])).toHaveLength(4);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(southKestevenAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
    vi.stubGlobal('fetch', vi.fn(async () => html('err', { status: 500 })));
    await expect(southKestevenAdapter.lookupAddresses(PC)).rejects.toThrow(/500/);
  });
});

// ── Stafford ─────────────────────────────────────────────────────────────────

function staffordSearch(rows: string[], next: boolean): string {
  return `<form class="views-exposed-form" data-drupal-selector="views-exposed-form-about-my-area-page-1" action="/bins"></form>
<div class="view-content">${rows
    .map(r => `<div class="views-row"><div class="field-content"><a href="/address/${r}">${r.slice(-1)} Test Street Testtown ZZ1 1ZZ</a></div></div>`)
    .join('\n')}</div>
${next ? '<li class="pager__item pager__item--next"><a href="?page=1">Next</a></li>' : ''}`;
}

const STAFFORD_PROPERTY = `<h2>My Area</h2>
<table class="table my-area " style="border:none;"><tbody>
<tr><td>Postcode</td><td>  ZZ11ZZ</td></tr>
<tr><td>Property</td><td> 1 Test Street Testtown  ZZ1 1ZZ</td></tr>
<tr><td>Next refuse (green bin) collection date</td><td>  Sat 19  Dec 2026</td></tr>
<tr><td>Next recycling (blue bin and bag) collection date</td><td>  Tue 29  Dec 2026</td></tr>
</tbody></table>`;

describe('Stafford', () => {
  it('parses search rows and the next-page marker', () => {
    const p = parseStaffordSearch(staffordSearch(['900000000001', '900000000002'], true), PC);
    expect(p.hasNext).toBe(true);
    expect(p.addresses[0]).toEqual({ uprn: '900000000001', display: '1 Test Street Testtown ZZ1 1ZZ', postcode: PC });
    expect(parseStaffordSearch('<div class="view-empty">No record found.</div>', PC).addresses).toEqual([]);
    expect(() => parseStaffordSearch('<html>maintenance</html>', PC)).toThrow();
  });

  it('parses the next collection dates and drops past ones', () => {
    expect(parseStaffordCollections(STAFFORD_PROPERTY, NOW).map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-19', 'general', 'green'],
      ['2026-12-29', 'recycling', 'blue'],
    ]);
    expect(parseStaffordCollections(STAFFORD_PROPERTY, new Date('2026-12-20T09:00:00Z'))).toHaveLength(1);
    expect(() => parseStaffordCollections('<html>oops</html>', NOW)).toThrow();
  });

  it('follows pages, sends the postcode without a space and rejects a 403', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string) => {
      const u = new URL(String(url));
      if (u.pathname === '/bins') {
        return u.searchParams.get('page') === '1'
          ? html(staffordSearch(['900000000003'], false))
          : html(staffordSearch(['900000000001', '900000000002'], true));
      }
      if (u.pathname.startsWith('/address/')) return html(STAFFORD_PROPERTY);
      return html('nope', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await staffordAdapter.lookupAddresses('zz1 1zz');
    expect(a.map(x => x.uprn)).toEqual(['900000000001', '900000000002', '900000000003']);
    expect(String(fetchMock.mock.calls[0][0])).toContain('field_add_data_postcode_value=ZZ11ZZ');
    expect(await staffordAdapter.getCollections(a[0])).toHaveLength(2);

    vi.stubGlobal('fetch', forbidden());
    await expect(staffordAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Wychavon ─────────────────────────────────────────────────────────────────

const WY_ADDRESSES = {
  jArray: [
    { UPRN: '900000000001', Address_Short: '1 TEST STREET, TESTTOWN' },
    { UPRN: '900000000002', Address_Short: '2 TEST STREET, TESTTOWN', Historical: true },
  ],
};

const WY_RESULT = `<div class="panel-heading"><strong>Upcoming collections</strong></div>
<table class="table table-striped"><tbody>
<tr>
<td><a href="#"><img src="blackbin.png" alt="Black wheelie bin"></a></td>
<td>Non-recyclable waste collection
<div class="alert alert-info"><strong>Did you know?</strong> You can recycle small electricals.</div></td>
<td><strong>Wednesday 16/12/2026</strong><br>Wednesday 23/12/2026<br>Thursday 07/01/2027</td>
</tr>
<tr>
<td><img src="greenbin.png" alt="Green wheelie bin"></td>
<td>Recycling collection</td>
<td><strong>Thursday 31/12/2026</strong><br>Thursday 14/01/2027</td>
</tr>
<tr>
<td><img src="brownbin.png" alt="Brown wheelie bin"></td>
<td>Garden waste collection</td>
<td>Thursday 31/12/2026</td>
</tr>
</tbody></table>`;

const WY_SEARCH_SCREEN = (err: string) => `<form id="sw2WDCBinLookupFrm" name="sw2WDCBinLookupFrm" method="post" action="HandleSearchScreen">
<input type="hidden" id="errstatus" name="errstatus" value="${err}" /></form>`;

describe('Wychavon', () => {
  it('parses addresses and skips historical ones and the no-records marker', () => {
    expect(parseWychavonAddresses(WY_ADDRESSES, PC)).toEqual([
      { uprn: '900000000001', display: '1 TEST STREET, TESTTOWN', postcode: PC },
    ]);
    expect(parseWychavonAddresses({ jArray: [{ norecsmsg: 'No Records Found' }] }, PC)).toEqual([]);
    expect(() => parseWychavonAddresses({}, PC)).toThrow();
  });

  it('parses the upcoming collections table', () => {
    expect(parseWychavonCollections(WY_RESULT, NOW).map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'general', 'black'],
      ['2026-12-31', 'recycling', 'green'],
      ['2026-12-31', 'garden', 'brown'],
      ['2027-01-07', 'general', 'black'],
      ['2027-01-14', 'recycling', 'green'],
    ]);
  });

  it('returns [] for an unknown property and throws when the service is down', () => {
    expect(parseWychavonCollections(WY_SEARCH_SCREEN(''), NOW)).toEqual([]);
    expect(() => parseWychavonCollections(WY_SEARCH_SCREEN('TRUE'), NOW)).toThrow(/unavailable/);
    expect(() => parseWychavonCollections('<html>?</html>', NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed and rejects a 403', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/jaxrs/PostCode')) return json(WY_ADDRESSES);
      if (u.endsWith('/HandleSearchScreen')) {
        expect(new URLSearchParams(String(init?.body)).get('alAddrsel')).toBe('900000000001');
        return html(WY_RESULT);
      }
      return html('nope', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await wychavonAdapter.lookupAddresses('zz11zz');
    expect(a).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('pcode=ZZ11ZZ');
    expect(await wychavonAdapter.getCollections(a[0])).toHaveLength(5);

    vi.stubGlobal('fetch', forbidden());
    await expect(wychavonAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── North Hertfordshire ──────────────────────────────────────────────────────

const NH_SHELL = `<script>var CSRF = 'csrf123';
var AJAX_URL =
	'/w/ajax?webpage_subpage_id=PAG0000000TEST1&webpage_token=abc';</script><div id="placeholder"></div>`;

const NH_PARAMS = {
  settings: { wrapper: '16', flag: null },
  levels: 'LEVELTOKEN',
  display_limit: '75',
  presenter_settings: { records_limit: '75', min_characters: 3 },
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

const NH_FORM_HTML = `<form class="page_widget_group" data-input_name="payload[P][W]" data-submit_destination="/w/webpage/find-bin-collection-day-input-address?webpage_subpage_id=PAG0000000TEST1&amp;webpage_token=abc" method="post">
<input type="hidden" name="form_check" value="fc1">
<input type="hidden" name="submitted_page_id" value="PAG0000000TEST1">
<input type="hidden" name="submission_token" value="st1">
<div class="fragment_presenter_template_edit" data-instance_name="system_presenter_input_relation_path_type_ahead" data-params="${esc(JSON.stringify(NH_PARAMS))}">
<input class="relation_path_type_ahead_search" type="text" value="">
<input class="required relation_path_value" type="text" value="" name="payload[P][W][C][formtable][K][F2]">
</div>
<input class="btn" type="submit" name="payload[P][W][C][formtable][K][F1]" value="Select address and continue">
</form>`;

const NH_RESULTS = `<ul class="result_list ">
<li class=" active" data-id="11111" data-ts_interaction="record" aria-label="1 Test Street Testtown ZZ1 1ZZ">1 Test Street</li>
<li class="" data-id="22222" data-ts_interaction="record" aria-label="2 Test Street Testtown ZZ1 1ZZ">2 Test Street</li>
</ul>`;

function nhCard(name: string, container: string, date: string, cycle: string): string {
  return `<div class="listing_template_row row"><div class="listing_template_record formatted_text_wrapper col-sm-12 col-md-12 col-lg-12 >"><table><tbody>
<tr><td><p><span><strong><span>${name}</span></strong></span></p></td><td><span><strong>${container}</strong></span></td></tr>
<tr><td><p><span><strong>Next collection</strong></span><br>${date}</p>
<p><strong><span>Collection cycle</span></strong><br>${cycle}</p></td><td><p><img src="x.png" alt=""></p></td></tr>
</tbody></table></div></div>`;
}

const NH_DETAILS = `<p>Next bin collection days for: </p><p>1, TEST STREET, TESTTOWN, ZZ1 1ZZ</p>
<div class="listing_template">
${nhCard('Garden Waste', 'Brown lid bin', 'Thursday 24th December 2026', 'Every Thursday fortnightly')}
${nhCard('Non-Recyclable Waste', 'Purple lid bin', 'Tuesday 29th December 2026', 'Every 3rd Friday')}
${nhCard('Food Waste', 'Brown caddy', 'Tuesday 15th December 2026', 'Every Friday')}
${nhCard('Cardboard &amp; Paper', 'Blue lid bin', 'Monday 11th January 2027', 'Every 3rd Friday')}
</div>`;

describe('North Hertfordshire', () => {
  it('reads the type-ahead settings and form fields', () => {
    const f = parseNorthHertsForm(NH_FORM_HTML);
    expect(f.typeAhead.levels).toBe('LEVELTOKEN');
    expect(f.valueField).toBe('payload[P][W][C][formtable][K][F2]');
    expect(f.fields.form_check).toBe('fc1');
    expect(f.fields['payload[P][W][C][formtable][K][F1]']).toBe('Select address and continue');
    expect(f.submitUrl).toContain('&webpage_token=abc');
    expect(() => parseNorthHertsForm('<div></div>')).toThrow();
  });

  it('flattens nested params like jQuery', () => {
    const p = new URLSearchParams();
    flattenParams('settings', { a: { b: '1' }, c: null, d: ['x', 'y'] }, p);
    expect([...p.entries()]).toEqual([['settings[a][b]', '1'], ['settings[c]', ''], ['settings[d][]', 'x'], ['settings[d][]', 'y']]);
  });

  it('parses results and the no-results hint', () => {
    expect(parseNorthHertsResults(NH_RESULTS, PC)).toEqual([
      { uprn: '11111', display: '1 Test Street Testtown ZZ1 1ZZ', postcode: PC },
      { uprn: '22222', display: '2 Test Street Testtown ZZ1 1ZZ', postcode: PC },
    ]);
    expect(parseNorthHertsResults('<div class="type_ahead_hint">No results</div>', PC)).toEqual([]);
    expect(() => parseNorthHertsResults('<html>error</html>', PC)).toThrow();
  });

  it('parses collection cards and drops past dates', () => {
    const c = parseNorthHertsCollections(NH_DETAILS, NOW);
    expect(c.map(x => [x.date, x.bin_type, x.colour, x.frequency])).toEqual([
      ['2026-12-24', 'garden', 'brown', 'fortnightly'],
      ['2026-12-29', 'general', 'purple', 'unknown'],
      ['2027-01-11', 'recycling', 'blue', 'unknown'],
    ]);
    expect(c[2].notes).toBe('Cardboard & Paper - Blue lid bin');
    expect(() => parseNorthHertsCollections('<html>?</html>', NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed and rejects a 403', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      const body = init?.body ? new URLSearchParams(String(init.body)) : null;
      if (u.includes('ajax_action=html_get_type_ahead_results')) {
        expect(body?.get('search_string')).toBe(PC);
        expect(body?.get('levels')).toBe('LEVELTOKEN');
        expect(body?.get('presenter_settings[records_limit]')).toBe('75');
        expect(body?.get('context_page_id')).toBe('PAG0000000TEST1');
        return html(NH_RESULTS);
      }
      if (u.includes('find-bin-collection-day-show-details')) return json({ data: NH_DETAILS });
      if (u.includes('find-bin-collection-day-input-address')) {
        if (!body) return html(NH_SHELL, { headers: { 'set-cookie': 'sess=s1; path=/' } });
        if (body.get('payload[P][W][C][formtable][K][F2]')) {
          expect(body.get('form_check')).toBe('fc1');
          expect((init?.headers as Record<string, string>).Cookie).toContain('sess=s1');
          return json({ status: 'redirect', redirect_url: '/w/webpage/find-bin-collection-day-show-details?id=1' });
        }
        return json({ data: NH_FORM_HTML });
      }
      return html('nope', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await northHertfordshireAdapter.lookupAddresses('zz1 1zz');
    expect(a).toHaveLength(2);
    expect(await northHertfordshireAdapter.getCollections(a[0])).toHaveLength(3);

    vi.stubGlobal('fetch', forbidden());
    await expect(northHertfordshireAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
