// Synthetic tests for North Yorkshire, Cumberland, Westmorland and Furness,
// Blackburn with Darwen and Blackpool. fetch is faked; nothing leaves the
// process. Postcodes, UPRNs and addresses are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  badgeColour,
  localGovBinType,
  parseFindPage,
  parseViewPage,
} from '../adapters/_localgov-strict';
import { cumberlandAdapter } from '../adapters/cumberland';
import { westmorlandFurnessAdapter } from '../adapters/westmorland-furness';
import { blackburnAdapter } from '../adapters/blackburn';
import {
  extractFormBuildId,
  northYorkshireAdapter,
  parseAddressCommands,
  parseResultsHtml,
} from '../adapters/north-yorkshire';
import {
  blackpoolAdapter,
  extractJobs,
  jobsToCollections,
  parseAddressOptions,
} from '../adapters/blackpool';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');
const TODAY = '2026-12-17';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── LocalGov Drupal (Cumberland, Westmorland and Furness, Blackburn) ─────────

const FIND_PAGE = `
<form class="localgov-waste-collection-address-select-form" method="post">
  <select class="waste-address form-select required" data-drupal-selector="edit-uprn" id="edit-uprn" name="uprn" required="required">
    <option value="" selected="selected">Select an address</option>
    <option value="900000001" >1 Example Road, Testtown, ZZ1 1ZZ</option>
    <option value="900000002" >Flat 2, O&#039;Neill House, Testtown, ZZ1 1ZZ</option>
    <option value="900000002" >Flat 2, O&#039;Neill House, Testtown, ZZ1 1ZZ</option>
  </select>
</form>`;

// Cumberland-style markup: line break inside <li>, colour span is a label.
const VIEW_CUMBERLAND = `
<div class="waste-collection">
  <ul class="waste-collection__days">
    <li
      class="waste-collection__day">
      <span class="waste-collection__day--day"><time datetime="2026-12-10">10</time></span>
      <span class="waste-collection__day--type">Domestic Waste
      </span>
      <span class="waste-collection__day--colour waste-collection__day--refuse">Refuse</span>
    </li>
    <li
      class="waste-collection__day">
      <span class="waste-collection__day--day"><time datetime="2026-12-22">22</time></span>
      <span class="waste-collection__day--type">Recycling
      </span>
      <span class="waste-collection__day--colour waste-collection__day--recycling">Recycling</span>
    </li>
    <li
      class="waste-collection__day">
      <span class="waste-collection__day--day"><time datetime="2026-12-29">29</time></span>
      <span class="waste-collection__day--type">Domestic Waste
      </span>
      <span class="waste-collection__day--colour waste-collection__day--refuse">Refuse</span>
    </li>
  </ul>
</div>`;

// Blackburn-style markup: nested colour label span, two streams on one day.
const VIEW_BLACKBURN = `
<div class="waste-collection">
  <ul class="waste-collection__days">
    <li class="waste-collection__day">
      <span class="waste-collection__day--day"><time datetime="2026-12-22">22</time></span>
      <span class="waste-collection__day--type">
        Glass, metals and plastics
      </span>
      <span class="waste-collection__day--colour">
        <span class="waste-collection__day--colour-label">grey</span>
        <span class="waste-collection__day--icon waste-collection__day--icon--grey" aria-hidden="true"></span>
      </span>
    </li>
    <li class="waste-collection__day">
      <span class="waste-collection__day--day"><time datetime="2026-12-22">22</time></span>
      <span class="waste-collection__day--type">Paper and cardboard</span>
      <span class="waste-collection__day--colour">
        <span class="waste-collection__day--colour-label">blue</span>
      </span>
    </li>
    <li class="waste-collection__day">
      <span class="waste-collection__day--day"><time datetime="2026-12-29">29</time></span>
      <span class="waste-collection__day--type">General waste</span>
      <span class="waste-collection__day--colour">
        <span class="waste-collection__day--colour-label">burgundy</span>
      </span>
    </li>
  </ul>
</div>`;

describe('LocalGov strict parsing', () => {
  it('reads address options, decoding entities and skipping placeholders and repeats', () => {
    const out = parseFindPage(FIND_PAGE, PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testtown, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000002', display: "Flat 2, O'Neill House, Testtown, ZZ1 1ZZ", postcode: PC },
    ]);
  });

  it('throws when the find page has no address list', () => {
    expect(() => parseFindPage('<html>maintenance</html>', PC)).toThrow(/unexpected address page/);
  });

  it('drops past days and leaves colour unknown when the badge is a label', () => {
    const out = parseViewPage(VIEW_CUMBERLAND, {}, TODAY);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.notes])).toEqual([
      ['2026-12-22', 'recycling', 'unknown', 'Recycling'],
      ['2026-12-29', 'general', 'unknown', 'Domestic Waste'],
    ]);
  });

  it('keeps two streams on the same day and reads nested colour labels', () => {
    const out = parseViewPage(VIEW_BLACKBURN, {}, TODAY);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'recycling', 'grey'],
      ['2026-12-22', 'recycling', 'blue'],
      ['2026-12-29', 'general', 'burgundy'],
    ]);
  });

  it('returns [] for a schedule page with no days, and throws for an unrelated page', () => {
    expect(parseViewPage('<div class="waste-collection"><p>No collections</p></div>', {}, TODAY)).toEqual([]);
    expect(() => parseViewPage('<html>error</html>', {}, TODAY)).toThrow(/unexpected schedule page/);
  });

  it('maps stream names', () => {
    expect(localGovBinType('General Waste')).toBe('general');
    expect(localGovBinType('Recyclable waste')).toBe('recycling');
    expect(localGovBinType('Non-recyclable waste')).toBe('general');
    expect(localGovBinType('Garden waste')).toBe('garden');
    expect(localGovBinType('Food waste')).toBe('food');
    expect(badgeColour('Refuse')).toBe('unknown');
    expect(badgeColour('Gray')).toBe('grey');
  });
});

describe.each([
  ['Cumberland', cumberlandAdapter, 'https://www.cumberland.gov.uk/bins-recycling-and-street-cleaning/waste-collections/bin-collection-schedule'],
  ['Westmorland and Furness', westmorlandFurnessAdapter, 'https://www.westmorlandandfurness.gov.uk/bins-recycling-and-street-cleaning/waste-collection-schedule'],
  ['Blackburn with Darwen', blackburnAdapter, 'https://blackburn.gov.uk/waste-collection-schedule'],
])('%s adapter', (_name, adapter, base) => {
  it('looks up addresses from the find page', async () => {
    const fetchMock = vi.fn(async () => new Response(FIND_PAGE, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await adapter.lookupAddresses('zz1 1zz');
    expect(out).toHaveLength(2);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe(`${base}/find?postcode=ZZ1%201ZZ`);
  });

  it('returns [] when the postcode is sent back to the search form', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: base } })));
    expect(await adapter.lookupAddresses(PC)).toEqual([]);
  });

  it('throws on HTTP errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(adapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
    await expect(adapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC })).rejects.toThrow(/HTTP 503/);
  });

  it('fetches the view page for the UPRN', async () => {
    const fetchMock = vi.fn(async () => new Response(VIEW_BLACKBURN, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await adapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe(`${base}/view/900000001`);
  });
});

// ── North Yorkshire ──────────────────────────────────────────────────────────

const NY_LOOKUP_PAGE = `
<form action="/search/site" method="get" id="search-block-form"><input type="hidden" name="form_build_id" value="form-search" /></form>
<form class="bin-calendar-lookup-form" action="/bin-calendar/lookup" method="post" id="bin-calendar-lookup-form">
  <input type="text" name="postcode" value="" />
  <input autocomplete="off" type="hidden" name="form_build_id" value="form-abc123" />
  <input type="hidden" name="form_id" value="bin_calendar_lookup_form" />
</form>`;

const NY_ADDRESS_COMMANDS = [
  { command: 'update_build_id', old: 'form-abc123', new: 'form-def456' },
  {
    command: 'invoke', selector: null, method: 'showResults',
    args: [{ '0': '- Select an address -', '900000011': '1 EXAMPLE ROAD, TESTTOWN', '900000012': '2 EXAMPLE ROAD, TESTTOWN' }],
  },
  { command: 'invoke', selector: '', method: 'setSelectedAddress', args: [''] },
];

const NY_NOT_FOUND_COMMANDS = [
  { command: 'update_build_id', old: 'a', new: 'b' },
  { command: 'insert', method: 'replaceWith', selector: '.js-address-info', data: '<h2>We couldn&rsquo;t find your address</h2>' },
];

const NY_RESULTS_HTML = `
<div class="container-fluid">
  <div id="upcoming-collection">
    <table>
      <thead><tr><th>Collection date</th><th>Collection day</th><th>Bin type</th></tr></thead>
      <tbody>
        <tr><td>10 December 2026</td><td>Thursday</td><td><i class="fa fa-trash"></i> Household waste <br></td></tr>
        <tr class="hide-collection-date show-collection-date"><td>17 December 2026</td><td>Thursday</td><td><i></i> Household waste <br></td></tr>
        <tr><td>24 December 2026</td><td>Thursday</td><td><i></i> Paper, card and cardboard <br><i></i> Garden waste <br></td></tr>
        <tr><td>8 January 2027</td><td>Friday</td><td><i></i> Glass, cans, plastic and cartons <br></td></tr>
      </tbody>
    </table>
  </div>
</div>`;

describe('North Yorkshire parsing', () => {
  it('takes the bin calendar form_build_id, not the search form one', () => {
    expect(extractFormBuildId(NY_LOOKUP_PAGE)).toBe('form-abc123');
    expect(extractFormBuildId('<html></html>')).toBeNull();
  });

  it('reads addresses from showResults and skips the placeholder', () => {
    const out = parseAddressCommands(NY_ADDRESS_COMMANDS, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000011', '900000012']);
    expect(out[0].display).toBe('1 EXAMPLE ROAD, TESTTOWN');
  });

  it('returns [] for an unknown postcode and throws on anything else', () => {
    expect(parseAddressCommands(NY_NOT_FOUND_COMMANDS, PC)).toEqual([]);
    expect(() => parseAddressCommands([{ command: 'settings' }], PC)).toThrow(/unexpected address response/);
  });

  it('parses the results table, splitting multi-stream days and dropping past ones', () => {
    const out = parseResultsHtml(NY_RESULTS_HTML, TODAY);
    expect(out.map(c => [c.date, c.bin_type, c.notes])).toEqual([
      ['2026-12-17', 'general', 'Household waste'],
      ['2026-12-24', 'recycling', 'Paper, card and cardboard'],
      ['2026-12-24', 'garden', 'Garden waste'],
      ['2027-01-08', 'recycling', 'Glass, cans, plastic and cartons'],
    ]);
  });

  it('treats "no dates" as empty and "technical problems" as a failure', () => {
    expect(parseResultsHtml('<h2>We couldn’t find your waste collection dates</h2>', TODAY)).toEqual([]);
    expect(parseResultsHtml('<h2>Your address isn’t in our area</h2>', TODAY)).toEqual([]);
    expect(() => parseResultsHtml('<h2>Sorry, it looks like we’re having technical problems</h2>', TODAY))
      .toThrow(/schedule unavailable/);
  });
});

describe('northYorkshireAdapter', () => {
  function stubNorthYorks(resultsHtml = NY_RESULTS_HTML) {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url === 'https://www.northyorks.gov.uk/bin-calendar/lookup') {
        return new Response(NY_LOOKUP_PAGE, { status: 200 });
      }
      if (method === 'POST' && url.includes('ajax_form=1')) {
        return new Response(JSON.stringify(NY_ADDRESS_COMMANDS), { status: 200 });
      }
      if (method === 'POST') {
        return new Response(null, {
          status: 303,
          headers: { location: 'https://www.northyorks.gov.uk/bin-calendar/Testarea/results/900000012' },
        });
      }
      if (url.endsWith('/results/900000012/ajax')) {
        return new Response(JSON.stringify([
          { command: 'add_css', data: [] },
          { command: 'insert', method: 'replaceWith', selector: '#init-results-container', data: resultsHtml },
        ]), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('looks up addresses through the form AJAX call', async () => {
    const fetchMock = stubNorthYorks();
    const out = await northYorkshireAdapter.lookupAddresses('zz11zz');
    expect(out).toHaveLength(2);
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST');
    const body = new URLSearchParams(String(post?.[1]?.body));
    expect(body.get('form_build_id')).toBe('form-abc123');
    expect(body.get('form_id')).toBe('bin_calendar_lookup_form');
    expect(body.get('_triggering_element_value')).toBe('Find address');
  });

  it('submits the address, follows the area redirect and parses the schedule', async () => {
    const fetchMock = stubNorthYorks();
    const out = await northYorkshireAdapter.getCollections({ uprn: '900000012', display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
    const submit = fetchMock.mock.calls.find(c => c[1]?.method === 'POST');
    const body = new URLSearchParams(String(submit?.[1]?.body));
    expect(body.get('selected_address')).toBe('900000012');
    expect(body.get('submit')).toBe('Continue');
    expect(fetchMock.mock.calls.some(c => String(c[0]) ===
      'https://www.northyorks.gov.uk/bin-calendar/Testarea/results/900000012/ajax')).toBe(true);
  });

  it('throws when the council reports a technical problem', async () => {
    stubNorthYorks('<h2>Sorry, it looks like we’re having technical problems</h2>');
    await expect(northYorkshireAdapter.getCollections({ uprn: '900000012', display: 'x', postcode: PC }))
      .rejects.toThrow(/schedule unavailable/);
  });

  it('throws when the lookup page is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 500 })));
    await expect(northYorkshireAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });
});

// ── Blackpool ────────────────────────────────────────────────────────────────

const BP_ADDRESSES = [
  { Address: '1 Example Road, Testtown, ZZ1 1ZZ', UPRN: '900000021', BuildingNo: '1' },
  { Address: '2 Example Road, Testtown, ZZ1 1ZZ', UPRN: '900000022', BuildingNo: '2' },
  { Address: '', UPRN: '900000023', BuildingNo: '3' },
];

const BP_JOBS = [
  { FeatureName: 'Food caddy', Status: 'Closed-Complete', ScheduledDate: '2026-12-10', ExceptionDescription: '' },
  { FeatureName: 'Grey lid bin', Status: 'Not Started', ScheduledDate: '2026-12-21', ExceptionDescription: '' },
  { FeatureName: 'Food caddy', Status: 'Not Started', ScheduledDate: '2026-12-21', ExceptionDescription: '' },
  { FeatureName: 'Blue lid bin', Status: 'Not Started', ScheduledDate: '2026-12-28', ExceptionDescription: '' },
  { FeatureName: 'Brown lid bin', Status: 'Not Started', ScheduledDate: '2026-12-28', ExceptionDescription: '' },
  { FeatureName: null, Status: 'Not Started', ScheduledDate: '2026-12-29', ExceptionDescription: '' },
];

const BP_CALENDAR = `<div class="row"><div id="calendar-dates"></div>
<div id="collection-data" style="display: none;" hidden>${JSON.stringify(BP_JOBS)}</div></div>`;

describe('Blackpool parsing', () => {
  it('reads address options and treats an empty body as no results', () => {
    expect(parseAddressOptions(JSON.stringify(BP_ADDRESSES), PC).map(a => a.uprn)).toEqual(['900000021', '900000022']);
    expect(parseAddressOptions('', PC)).toEqual([]);
    expect(() => parseAddressOptions('<html>oops</html>', PC)).toThrow(/unexpected address response/);
  });

  it('maps containers and keeps two recycling bins on the same day', () => {
    const out = jobsToCollections(extractJobs(BP_CALENDAR), TODAY);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-21', 'general', 'grey'],
      ['2026-12-21', 'food', 'unknown'],
      ['2026-12-28', 'recycling', 'blue'],
      ['2026-12-28', 'recycling', 'brown'],
    ]);
  });

  it('throws on the council error alert', () => {
    expect(() => extractJobs('<div class="alert">Unable to fetch collection information for this address</div>'))
      .toThrow(/unavailable/);
  });
});

describe('blackpoolAdapter', () => {
  it('posts the postcode and the UPRN as the council form does', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/GetAddressOptions')) return new Response(JSON.stringify(BP_ADDRESSES), { status: 200 });
      if (url.endsWith('/ShowCalendarData')) return new Response(BP_CALENDAR, { status: 200 });
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const addrs = await blackpoolAdapter.lookupAddresses('zz1 1zz');
    expect(addrs).toHaveLength(2);
    const cols = await blackpoolAdapter.getCollections(addrs[1]);
    expect(cols).toHaveLength(4);
    const lookupBody = new URLSearchParams(String(fetchMock.mock.calls[0][1]?.body));
    expect(lookupBody.get('inputtedAddress')).toBe(PC);
    const calBody = new URLSearchParams(String(fetchMock.mock.calls[1][1]?.body));
    expect(calBody.get('UPRN')).toBe('900000022');
  });

  it('throws on HTTP errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 502 })));
    await expect(blackpoolAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 502/);
  });
});
