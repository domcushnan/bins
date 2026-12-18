// Synthetic tests for the batch 5 "mids" adapters: Warwick, Newark and
// Sherwood, and Lichfield. fetch is faked; nothing leaves the
// process. Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseWarwickCollections, parseWarwickSearch, warwickAdapter } from '../adapters/warwick';
import {
  newarkSherwoodAdapter,
  parseNewarkAddresses,
  parseNewarkCalendar,
} from '../adapters/newark-sherwood';
import { bartecToAddresses, lichfieldAdapter, parseLichfieldTasks } from '../adapters/lichfield';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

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

// ── Warwick ──────────────────────────────────────────────────────────────────

const WARWICK_SEARCH = `<h1>Search Results</h1>
<div class="margin-bottom-15">Select an address below for property information:</div>
<p><a href="/PropertyPortal/Property/Recycling/900000000001">1 Test Street, Testtown, ZZ1 1ZZ</a></p>
<p><a href="/PropertyPortal/Property/Recycling/900000000002">2 Test Street, Testtown, ZZ1 1ZZ</a></p>`;

const WARWICK_PROPERTY = `<p>This property has a refuse collection every week, a food waste collection every week, and a recycling collection every fortnight.</p>
<div class="row">
<div class="col-sm-4 col-lg-3"><div class="card"><img src="/x.png" alt="Refuse">
<div class="col-xs-12 text-center waste-dates margin-bottom-15">
<p><strong>Refuse<br />Wednesday</strong></p>
<p>16/12/2026</p>
<p><strong>Tue 22/12/2026</strong></p>
<p>30/12/2026</p>
</div></div></div>
<div class="col-sm-4 col-lg-3"><div class="card"><img src="/y.png" alt="Recycling">
<div class="col-xs-12 text-center waste-dates margin-bottom-15">
<p><strong>Recycling<br />Thursday</strong></p>
<p><strong>Sat 02/01/2027</strong></p>
<p><strong>Sat 02/01/2027</strong></p>
</div></div></div>
<div class="col-sm-4 col-lg-3"><div class="card"><img src="/z.png" alt="Downloadable Calendars"></div></div>
</div>`;

describe('Warwick', () => {
  it('parses search links into addresses', () => {
    const a = parseWarwickSearch(WARWICK_SEARCH, PC);
    expect(a).toHaveLength(2);
    expect(a[0]).toEqual({ uprn: '900000000001', display: '1 Test Street, Testtown, ZZ1 1ZZ', postcode: PC });
  });

  it('returns [] when the portal finds nothing', () => {
    expect(parseWarwickSearch('<h1>Search Results</h1><p>Sorry, no properties match the criteria</p>', PC)).toEqual([]);
  });

  it('parses cards, drops past dates and reads frequency', () => {
    const c = parseWarwickCollections(WARWICK_PROPERTY, NOW);
    expect(c.map(x => [x.date, x.bin_type, x.frequency])).toEqual([
      ['2026-12-22', 'general', 'weekly'],
      ['2026-12-30', 'general', 'weekly'],
      ['2027-01-02', 'recycling', 'fortnightly'],
    ]);
  });

  it('throws on a page without cards', () => {
    expect(() => parseWarwickCollections('<html>maintenance</html>', NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed and throws on HTTP errors', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes('/Search') ? html(WARWICK_SEARCH) : html(WARWICK_PROPERTY),
    );
    vi.stubGlobal('fetch', fetchMock);
    const a = await warwickAdapter.lookupAddresses('zz1 1zz');
    expect(a).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('postcode=ZZ1%201ZZ');
    expect(await warwickAdapter.getCollections(a[0])).toHaveLength(3);

    vi.stubGlobal('fetch', vi.fn(async () => html('err', { status: 500 })));
    await expect(warwickAdapter.lookupAddresses(PC)).rejects.toThrow(/500/);
  });

  it('returns [] for a property bounced to its details page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: '/PropertyPortal/Property/Details/900000000001' },
    })));
    expect(await warwickAdapter.getCollections({ uprn: '900000000001', display: 'x', postcode: PC })).toEqual([]);
  });
});

// ── Newark and Sherwood ──────────────────────────────────────────────────────

const NEWARK_FORM = `<form method="post" action="./" id="ctl01">
<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="vs&amp;1" />
<input type="hidden" name="__VIEWSTATEGENERATOR" id="__VIEWSTATEGENERATOR" value="GEN" />
<input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="ev" />
<input name="ctl00$MainContent$TextBoxSearch" type="text" id="MainContent_TextBoxSearch" />
</form>`;

const NEWARK_RESULTS = `${NEWARK_FORM}<h3>Search results</h3><div class="list-group">
<p><a href="collection.aspx?pid=900000000011" class="list-group-item"><i class="fas"></i>11 Fake Road, Testville</a></p>
<p><a href="collection.aspx?pid=900000000012" class="list-group-item"><i class="fas"></i>12 Fake Road, Testville</a></p>
</div>`;

const row = (cls: string, text: string) =>
  `<tr class="${cls}"><td><div><span class="icon"><i></i></span><span class="ms-2">${text}</span></div></td></tr>`;

const NEWARK_CALENDAR = `<h1>Bin collection calendar</h1>
<div class="col-sm-4 col-lg-3"><table class="table table-sm"><thead><tr><th>December 2026</th></tr></thead>
${row('bin_refuse', 'Green refuse, Tuesday 15th')}
${row('bin_recycle', 'Silver recycling, Monday 21st')}
${row('bin_glass', 'Teal lid glass recycling, Thursday 31st')}
</table></div>
<div class="col-sm-4 col-lg-3"><table class="table table-sm"><thead><tr><th>January 2027</th></tr></thead>
${row('bin_garden', 'Brown garden recycling, Friday 15th')}
</table></div>`;

describe('Newark and Sherwood', () => {
  it('parses address links', () => {
    const a = parseNewarkAddresses(NEWARK_RESULTS, PC);
    expect(a.map(x => x.uprn)).toEqual(['900000000011', '900000000012']);
    expect(a[0].display).toBe('11 Fake Road, Testville');
  });

  it('parses the calendar across months and drops past dates', () => {
    const c = parseNewarkCalendar(NEWARK_CALENDAR, NOW);
    expect(c.map(x => [x.date, x.bin_type, x.colour])).toEqual([
      ['2026-12-21', 'recycling', 'silver'],
      ['2026-12-31', 'glass', 'teal'],
      ['2027-01-15', 'garden', 'brown'],
    ]);
  });

  it('throws on an unexpected calendar page', () => {
    expect(() => parseNewarkCalendar('<p>oops</p>', NOW)).toThrow();
  });

  it('posts back the form state with the postcode', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? html(NEWARK_RESULTS) : html(NEWARK_FORM),
    );
    vi.stubGlobal('fetch', fetchMock);
    const a = await newarkSherwoodAdapter.lookupAddresses(PC);
    expect(a).toHaveLength(2);
    const body = new URLSearchParams(String(fetchMock.mock.calls[1][1]?.body));
    expect(body.get('__VIEWSTATE')).toBe('vs&1');
    expect(body.get('ctl00$MainContent$TextBoxSearch')).toBe(PC);

    vi.stubGlobal('fetch', vi.fn(async () => html(NEWARK_CALENDAR)));
    expect(await newarkSherwoodAdapter.getCollections(a[0])).toHaveLength(3);
  });

  it('returns [] when the search finds nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html(NEWARK_FORM)));
    expect(await newarkSherwoodAdapter.lookupAddresses(PC)).toEqual([]);
  });
});

// ── Lichfield ────────────────────────────────────────────────────────────────

const card = (heading: string, date: string) =>
  `<li class="list__item"><div class="boxed"><img alt="x"><h3 class="bin-collection-tasks__heading"><span class="visually-hidden">Your next </span>${heading}<span class="visually-hidden"> collection</span></h3><div class="bin-collection-tasks__content"><p class="bin-collection-tasks__day">Tuesday</p><p class="bin-collection-tasks__date">${date}</p></div></div></li>`;

const LICHFIELD_PAGE = `<div class="bin-collection-results"><ul class="list bin-collection-tasks">
${card('Blue Bin', '22nd December')}
${card('Blue Bag', '22nd December')}
${card('Black Bin', '5th January')}
${card('Brown Bin', '1st December')}
<li class="list__item"><div class="boxed"><a href="#"><h3 class="bin-collection-tasks__heading">Download collection calendar</h3></a></div></li>
</ul></div>`;

describe('Lichfield', () => {
  it('maps Bartec addresses', () => {
    const a = bartecToAddresses({ success: true, addresses: [{ uprn: '900000000021', label: '21 Made Up Close' }] }, PC);
    expect(a).toEqual([{ uprn: '900000000021', display: '21 Made Up Close', postcode: PC }]);
  });

  it('parses task cards, infers the year and keeps bin and bag', () => {
    const c = parseLichfieldTasks(LICHFIELD_PAGE, NOW);
    expect(c.map(x => [x.date, x.bin_type, x.colour, x.notes])).toEqual([
      ['2026-12-22', 'recycling', 'blue', 'Blue Bin'],
      ['2026-12-22', 'recycling', 'blue', 'Blue Bag'],
      ['2027-01-05', 'general', 'black', 'Black Bin'],
    ]);
  });

  it('treats a JSON 404 "no addresses" as empty, and other failures as errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false, error: 'No addresses found' }, { status: 404 })));
    expect(await lichfieldAdapter.lookupAddresses(PC)).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => html('<html>not found</html>', { status: 404 })));
    await expect(lichfieldAdapter.lookupAddresses(PC)).rejects.toThrow(/404/);
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes('bartec_ajax')
        ? json({ success: true, addresses: [{ uprn: '900000000021', label: '21 Made Up Close' }] })
        : html(LICHFIELD_PAGE),
    );
    vi.stubGlobal('fetch', fetchMock);
    const a = await lichfieldAdapter.lookupAddresses('zz1 1zz');
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/bartec_ajax\/ZZ11ZZ$/);
    expect(await lichfieldAdapter.getCollections(a[0])).toHaveLength(3);
  });
});
