// Synthetic tests for the Maldon, Rochford, North Norfolk and Broxbourne
// adapters. fetch is faked; nothing leaves the process. Postcodes, UPRNs and
// addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { maldonAdapter, parseMaldonAddresses, parseMaldonSummary } from '../adapters/maldon';
import { parseRochfordAddresses, parseRochfordSchedule, rochfordAdapter } from '../adapters/rochford';
import { northNorfolkAdapter, nnItemsToAddresses, parseNnBinDays } from '../adapters/north-norfolk';
import { broxbourneAdapter, parseBroxCollections } from '../adapters/broxbourne';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
    handler(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

function html(body: string, headers: Record<string, string> = {}) {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html', ...headers } });
}

function bodyOf(init?: RequestInit): URLSearchParams {
  return new URLSearchParams(String(init?.body ?? ''));
}

// ── Maldon ──────────────────────────────────────────────────────────────────

const MALDON_ADDRESSES = `<html><h1>Address Lookup</h1>
<form action="/maldon/AddressLookup/GetServiceSummary" method="post">
<select class="form-control" id="SelectedUprn" name="SelectedUprn">
<option value="900000001">1 Example Road, Testtown, ${PC}</option>
<option value="900000002">2 Example Road, Testtown, ${PC}</option>
<option value="900000001">1 Example Road, Testtown, ${PC}</option>
</select></form></html>`;

const MALDON_NONE = `<html><h1>Address Lookup</h1><div id="no-results" class="alert alert-danger"><strong>Address not found</strong></div></html>`;

function maldonPanel(title: string, last: string, next: string) {
  return `<div class="panel panel-default"><div class="panel-heading"><h2 class="panel-title"><strong>${title}</strong></h2></div>
<div class="panel-body">
<div class="row"><div class="col-sm-3"><strong>Last Collection</strong></div><div class="col-sm-9">${last}</div></div>
<div class="row"><div class="col-sm-3"><strong>Next Collection</strong></div><div class="col-sm-9">
${next}      </div></div>
<div class="row"><div class="col-sm-3"><strong>Normal Collection Schedule</strong></div><div class="col-sm-9">Thursday every other week</div></div>
</div></div>`;
}

const MALDON_SUMMARY = `<html><h1>Service Summary</h1><p>1 Example Road</p><div class="panel-group">
${maldonPanel('Refuse Collection', '17/12/2026', '02/01/2027')}
${maldonPanel('Recycling', '10/12/2026', '24/12/2026')}
${maldonPanel('Food', '17/12/2026', '17/12/2026')}
</div></html>`;

describe('maldon', () => {
  it('parses address options and strips the postcode', () => {
    const out = parseMaldonAddresses(MALDON_ADDRESSES, PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testtown', postcode: PC },
    ]);
  });

  it('returns [] for the not-found page and throws on an unexpected page', () => {
    expect(parseMaldonAddresses(MALDON_NONE, PC)).toEqual([]);
    expect(() => parseMaldonAddresses('<html><p>Oops</p></html>', PC)).toThrow();
  });

  it('recognises the standalone Green garden subscription panel',()=>{
    const summary=MALDON_SUMMARY.replace('Refuse Collection','Green');
    expect(parseMaldonSummary(summary,NOW).at(-1)?.bin_type).toBe('garden');
  });

  it('reads next collections and drops past dates', () => {
    const out = parseMaldonSummary(MALDON_SUMMARY, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'recycling', 'pink'],
      ['2027-01-02', 'general', 'grey'],
    ]);
  });

  it('runs the lookup and schedule against the portal', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchFn = stubFetch(url => {
      if (url.includes('/AddressLookup/LookupAddresses?Search=ZZ1%201ZZ')) return html(MALDON_ADDRESSES);
      if (url.includes('/ServiceSummary?uprn=900000002')) return html(MALDON_SUMMARY);
      return new Response('nope', { status: 404 });
    });
    const addrs = await maldonAdapter.lookupAddresses('zz1 1zz');
    expect(addrs).toHaveLength(2);
    const cols = await maldonAdapter.getCollections(addrs[1]);
    expect(cols).toHaveLength(2);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(maldonAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on a server error for the schedule', async () => {
    stubFetch(() => new Response('err', { status: 500 }));
    await expect(maldonAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC })).rejects.toThrow();
  });
});

// ── Rochford ────────────────────────────────────────────────────────────────

const ROCHFORD_PAGE = `<html><form action="/bins-and-collections" method="post" id="waste-collection-block-ajax-form">
<input id="edit-postcode" name="postcode" type="text" value="">
<button value="Find" type="submit" name="op">Find</button>
<input id="form_build_id" name="form_build_id" type="hidden" value="form-AAA111">
<input id="form_id" name="form_id" type="hidden" value="waste_collection_block_ajax_form">
</form></html>`;

const ROCHFORD_ADDRESS_FRAGMENT = `<div id="waste-collection-ajax-wrapper"><form>
<select class="waste-address" id="edit-uprn" name="uprn" required="required">
<option value="">Select an address</option>
<option value="E10000001-900000001">1 EXAMPLE ROAD, TESTTOWN. ${PC}</option>
<option value="E10000001-900000002">2 EXAMPLE ROAD, TESTTOWN. ${PC}</option>
</select>
<button value="View collection days" type="submit" name="op">View collection days</button>
<input id="form_build_id" name="form_build_id" type="hidden" value="form-BBB222">
<input id="form_id" name="form_id" type="hidden" value="waste_collection_block_ajax_form">
</form></div>`;

function rochfordRow(date: string, type: string, colour: string) {
  return `<tr class="govuk-table__row waste-collection__day">
<td class="waste-collection__day--day"><time datetime="${date}">${date.slice(8)}</time></td>
<td class="waste-collection__day--type">${type}
</td><td class="waste-collection__day--colour">${colour}</td></tr>`;
}

const ROCHFORD_SCHEDULE = `<div class="waste-collection__results"><div class="waste-collection__schedule">
<table class="waste-collection__month"><caption>December</caption><tbody class="waste-collection__days">
${rochfordRow('2026-12-17', 'Food Waste', 'Food Caddy')}
${rochfordRow('2026-12-24', 'Garden Waste', 'Green Bin')}
${rochfordRow('2026-12-24', 'Recyclables', 'Black Bin')}
${rochfordRow('2026-12-31', 'Non-recyclables', 'Purple Lid')}
</tbody></table></div></div>`;

function ajaxReply(fragment: string) {
  return new Response(
    JSON.stringify([
      { command: 'settings', settings: {} },
      { command: 'update_build_id', old: 'x', new: 'y' },
      { command: 'insert', method: 'replaceWith', selector: '#waste-collection-ajax-wrapper', data: fragment },
    ]),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('rochford', () => {
  it('parses address options and the no-properties reply', () => {
    const out = parseRochfordAddresses(ROCHFORD_ADDRESS_FRAGMENT, PC);
    expect(out).toEqual([
      { uprn: 'E10000001-900000001', display: '1 EXAMPLE ROAD, TESTTOWN', postcode: PC },
      { uprn: 'E10000001-900000002', display: '2 EXAMPLE ROAD, TESTTOWN', postcode: PC },
    ]);
    expect(parseRochfordAddresses('<div>No properties found for postcode: ZZ11ZZ</div>', PC)).toEqual([]);
    expect(() => parseRochfordAddresses('<div>Something else</div>', PC)).toThrow();
  });

  it('reads the calendar rows and drops past dates', () => {
    const out = parseRochfordSchedule(ROCHFORD_SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'garden', 'green'],
      ['2026-12-24', 'recycling', 'black'],
      ['2026-12-31', 'general', 'purple'],
    ]);
  });

  it('returns [] for a property with no schedule', () => {
    const frag = '<div class="waste-collection"><h2>No collection schedule found</h2><p>We could not retrieve the collection schedule for this property.</p></div>';
    expect(parseRochfordSchedule(frag, NOW)).toEqual([]);
    expect(() => parseRochfordSchedule('<div>Something broke</div>', NOW)).toThrow();
  });

  it('runs the three-step AJAX flow', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const posts: URLSearchParams[] = [];
    stubFetch((url, init) => {
      if (!init?.method) return html(ROCHFORD_PAGE, { 'Set-Cookie': 'SESS=abc; path=/' });
      const body = bodyOf(init);
      posts.push(body);
      if (body.get('_triggering_element_value') === 'Find') return ajaxReply(ROCHFORD_ADDRESS_FRAGMENT);
      return ajaxReply(ROCHFORD_SCHEDULE);
    });
    const addrs = await rochfordAdapter.lookupAddresses(PC);
    expect(addrs).toHaveLength(2);
    const cols = await rochfordAdapter.getCollections(addrs[0]);
    expect(cols).toHaveLength(3);
    const last = posts[posts.length - 1];
    expect(last.get('uprn')).toBe('E10000001-900000001');
    expect(last.get('form_build_id')).toBe('form-BBB222');
    expect(last.get('form_id')).toBe('waste_collection_block_ajax_form');
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(rochfordAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws when the AJAX reply is not JSON', async () => {
    stubFetch((url, init) => (init?.method ? html('<html>error</html>') : html(ROCHFORD_PAGE)));
    await expect(rochfordAdapter.lookupAddresses(PC)).rejects.toThrow(/not JSON/);
  });
});

// ── North Norfolk ───────────────────────────────────────────────────────────

const NN_LIST = [
  { disabled: false, group: null, selected: false, text: 'Please select an address...', value: '0' },
  { disabled: false, group: null, selected: false, text: `1 Example Road, Testtown, ${PC}`, value: '900000001' },
  { disabled: false, group: null, selected: false, text: `2 Example Road, Testtown, ${PC}`, value: '900000002' },
];

const NN_LANDING = `<html><main><form method="post" novalidate>
<input class="govuk-checkboxes__input" type="checkbox" id="Confirm" name="Confirm" value="true">
<input style="display:none" type="text" id="BusinessName" name="BusinessName" value="">
<input type="hidden" id="IsDirty" name="IsDirty" value="False" />
<input type="hidden" id="Journey" name="Journey" value="BinDaysJourney" />
<input name="__RequestVerificationToken" type="hidden" value="tok-1" />
<input name="Confirm" type="hidden" value="false"></form></main></html>`;

const NN_ADDRESS_STEP = `<html><main><form method="post" novalidate>
<input type="search" id="SearchPostcode" name="SearchPostcode" value="">
<select id="Address" name="Address"></select>
<input type="text" id="GisUprn" name="GisUprn" value="">
<input type="text" id="GisUsrn" name="GisUsrn" value="">
<input type="text" id="GisTownName" name="GisTownName" value="">
<input type="text" id="GisPostTown" name="GisPostTown" value="">
<input type="text" id="GisPostCode" name="GisPostCode" value="">
<textarea id="GisAddress" name="GisAddress"></textarea>
<input type="hidden" id="LocalSearch" name="LocalSearch" value="True">
<input type="hidden" id="IsDirty" name="IsDirty" value="False" />
<input name="__RequestVerificationToken" type="hidden" value="tok-2" /></form></main></html>`;

const NN_BIN_DAYS = `<html><main><p>Bin collection details</p><form method="post"><ul class="govuk-list">
<li><strong><span style="color:#7DA51B">Green bin</span></strong><br />
Your usual recycling collection day is <strong>Wednesday</strong><br />
Your next Green bin collection is <strong>Wednesday 23 December</strong></li>
<li><strong><span style="color:#777">Grey bin</span></strong><br />
Your usual waste collection day is <strong>Wednesday</strong><br />
Your next Grey bin collection is <strong>Saturday 02 January</strong></li>
<li><strong><span>Brown bin</span></strong><br />
Your next Brown bin collection is <strong>Wednesday 16 December</strong></li>
</ul><input name="__RequestVerificationToken" type="hidden" value="tok-3" /></form></main></html>`;

describe('north norfolk', () => {
  it('maps the address list, skipping the placeholder', () => {
    expect(nnItemsToAddresses(NN_LIST, PC)).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testtown', postcode: PC },
    ]);
    expect(nnItemsToAddresses(NN_LIST.slice(0, 1), PC)).toEqual([]);
    expect(() => nnItemsToAddresses({ error: 1 }, PC)).toThrow();
  });

  it('parses the bin days page and rolls year-less dates forward', () => {
    const out = parseNnBinDays(NN_BIN_DAYS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'recycling', 'green'],
      ['2027-01-02', 'general', 'grey'],
    ]);
  });

  it('returns [] for the no-dates warning and throws on an unexpected page', () => {
    const warn = '<html><main><p>Bin collection details</p><div>Sorry, we were unable to find upcoming domestic bin collection dates for this property.</div></main></html>';
    expect(parseNnBinDays(warn, NOW)).toEqual([]);
    expect(() => parseNnBinDays('<html><main><p>Bin collection details</p></main></html>', NOW)).toThrow();
    expect(() => parseNnBinDays('<html><main><p>Session expired</p></main></html>', NOW)).toThrow();
  });

  it('walks the journey with cookies and the chosen UPRN', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    let addressPost: URLSearchParams | null = null;
    const cookieSeen: string[] = [];
    stubFetch((url, init) => {
      const cookie = (init?.headers as Record<string, string> | undefined)?.Cookie;
      if (cookie) cookieSeen.push(cookie);
      if (url.includes('GetAddressList')) return new Response(JSON.stringify(NN_LIST), { status: 200 });
      if (url.includes('GetAddressForUprn')) {
        return new Response(JSON.stringify({ bS7666USRN: 12345678, townName: 'Testtown', postTown: 'TESTTOWN', postcode: PC }), { status: 200 });
      }
      if (url.endsWith('/Launch/New/BinDaysJourney')) {
        return new Response(null, { status: 302, headers: { Location: '/xforms/NewJourneyLanding/Show/BinDaysJourney', 'Set-Cookie': 'xf=1; path=/' } });
      }
      if (url.endsWith('/NewJourneyLanding/Show/BinDaysJourney') && !init?.method) return html(NN_LANDING);
      if (url.endsWith('/NewJourneyLanding/Show/BinDaysJourney')) {
        expect(bodyOf(init).get('Confirm')).toBe('true');
        return new Response(null, { status: 302, headers: { Location: '/xforms/Address/Show/CollectionAddress' } });
      }
      if (url.endsWith('/Address/Show/CollectionAddress') && !init?.method) return html(NN_ADDRESS_STEP);
      if (url.endsWith('/Address/Show/CollectionAddress')) {
        addressPost = bodyOf(init);
        return new Response(null, { status: 302, headers: { Location: '/xforms/BinDays/Show/BinDays' } });
      }
      if (url.endsWith('/BinDays/Show/BinDays')) return html(NN_BIN_DAYS);
      return new Response('nope', { status: 404 });
    });
    const addrs = await northNorfolkAdapter.lookupAddresses(PC);
    expect(addrs).toHaveLength(2);
    const cols = await northNorfolkAdapter.getCollections(addrs[0]);
    expect(cols).toHaveLength(2);
    expect(addressPost!.get('GisUprn')).toBe('900000001');
    expect(addressPost!.get('GisUsrn')).toBe('12345678');
    expect(addressPost!.get('__RequestVerificationToken')).toBe('tok-2');
    expect(cookieSeen.some(c => c.includes('xf=1'))).toBe(true);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(northNorfolkAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Broxbourne ──────────────────────────────────────────────────────────────

const BROX_START = `<html><form class="form form--block form--form-builder" method="post" action="/xfp/form/205">
<input type="hidden" name="__token" value="t1">
<input type="hidden" name="page" id="page" value="490">
<input class="form__field" id="qa_0_0" type="text" name="qa_0_0" value="">
<button type="submit" name="callback" value="cb-123" class="btn--lookup">Find address</button>
<button type="submit" name="next" value="Next">Next</button></form></html>`;

const BROX_ADDRESSES = `<html><form class="form form--form-builder" method="post" action="/xfp/form/205">
<input type="hidden" name="__token" value="t2">
<input type="hidden" name="page" id="page" value="490">
<input class="form__field" type="text" name="qa_0_0" value="${PC}">
<button type="submit" name="callback" value="cb-123">Find address</button>
<select class="form__select" name="qa_1_0"><option value="">Select</option>
<option value="900000001">1 Example Road, Testtown, ${PC}</option>
<option value="900000002">2 Example Road, Testtown, ${PC}</option>
<option value="900000099">My address was not found</option></select>
<button type="submit" name="next" value="Next">Next</button></form></html>`;

const BROX_NO_ADDRESSES = BROX_START.replace('value=""', `value="${PC}"`);

const BROX_RESULTS = `<html><h2>Results</h2><table><tbody>
<tr><td><strong>Collection Date</strong></td><td><strong>Service</strong></td></tr>
<tr><td>Thu&nbsp;24&nbsp;Dec</td><td>Recycling</td></tr>
<tr><td>Thu&nbsp;31&nbsp;Dec</td><td>Domestic&nbsp;</td></tr>
<tr><td>Thu&nbsp;17&nbsp;Dec</td><td>Food&nbsp;</td></tr>
<tr><td>&nbsp;&nbsp;</td><td>Green Waste</td></tr>
</tbody></table></html>`;

describe('broxbourne', () => {
  it('parses the results table, skipping blank and past dates', () => {
    const out = parseBroxCollections(BROX_RESULTS, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-24', 'recycling'],
      ['2026-12-31', 'general'],
    ]);
    expect(() => parseBroxCollections('<html><p>Error</p></html>', NOW)).toThrow();
  });

  it('runs the lookup and the results step', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const posts: URLSearchParams[] = [];
    stubFetch((url, init) => {
      if (!init?.method || init.method === 'GET') return html(BROX_START, { 'Set-Cookie': 'jadu=1; path=/' });
      const body = bodyOf(init);
      posts.push(body);
      if (body.get('callback')) return html(BROX_ADDRESSES);
      return html(BROX_RESULTS);
    });
    const addrs = await broxbourneAdapter.lookupAddresses(PC);
    expect(addrs).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testtown', postcode: PC },
    ]);
    expect(posts[0].get('qa_0_0')).toBe(PC);
    expect(posts[0].get('callback')).toBe('cb-123');
    const cols = await broxbourneAdapter.getCollections(addrs[1]);
    expect(cols).toHaveLength(2);
    const last = posts[posts.length - 1];
    expect(last.get('qa_1_0')).toBe('900000002');
    expect(last.get('next')).toBe('Next');
  });

  it('returns [] when the postcode offers no address list', async () => {
    stubFetch((url, init) => html(init?.method === 'POST' ? BROX_NO_ADDRESSES : BROX_START));
    await expect(broxbourneAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(broxbourneAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
