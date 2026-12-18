// Synthetic tests for the batch 7 "mids" adapters: Amber Valley, Rushcliffe,
// Newcastle-under-Lyme and East Staffordshire. fetch is faked; nothing leaves
// the process. Postcodes, UPRNs, record ids and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  amberValleyAdapter,
  parseAmberValleyAddresses,
  parseAmberValleyCollections,
} from '../adapters/amber-valley';
import {
  parseRushcliffeAddresses,
  parseRushcliffeCollections,
  readRushcliffeForm,
  rushcliffeAdapter,
  WRITES_ON_LOOKUP as RUSHCLIFFE_WRITES,
} from '../adapters/rushcliffe';
import {
  newcastleUnderLymeAdapter,
  parseNewcastleUnderLymeAddresses,
  parseNewcastleUnderLymeCollections,
} from '../adapters/newcastle-under-lyme';
import {
  eastStaffordshireAdapter,
  parseEastStaffsCollections,
  parseEastStaffsSearch,
} from '../adapters/east-staffordshire';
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

// ── Amber Valley ─────────────────────────────────────────────────────────────

const AV_PROPS = [
  { uprn: '900000000001', addressComma: '1 Test Street, Testtown', postcode: PC },
  { uprn: '900000000002', addressComma: '2 Test Street, Testtown', postcode: 'ZZ11ZZ' },
  { uprn: '900000000003', addressComma: '3 Other Road, Testtown', postcode: 'ZZ9 9ZZ' },
  { uprn: null, streetAddress: 'Test Street', usrn: 1 },
];

const AV_DETAILS = {
  UPRN: '900000000001',
  refuseNextDate: '2026-12-23T00:00:00',
  recyclingNextDate: '2026-12-30T00:00:00',
  greenNextDate: '0001-01-01T00:00:00',
  NextFoodDate: '2026-12-17T00:00:00',
  communalRefNextDate: '1900-01-01T00:00:00',
  communalRycNextDate: '1900-01-01T00:00:00',
  communalRefuse: false,
  communalRecycle: false,
  weeklyCollection: false,
};

describe('Amber Valley', () => {
  it('keeps properties in the postcode and skips street rows', () => {
    const a = parseAmberValleyAddresses(AV_PROPS, PC);
    expect(a.map((x) => x.uprn)).toEqual(['900000000001', '900000000002']);
    expect(a[0].display).toBe('1 Test Street, Testtown');
    expect(parseAmberValleyAddresses([], PC)).toEqual([]);
    expect(() => parseAmberValleyAddresses({}, PC)).toThrow();
  });

  it('reads next dates, skipping placeholders and past dates', () => {
    const c = parseAmberValleyCollections(AV_DETAILS, NOW);
    expect(c.map((x) => [x.date, x.bin_type, x.frequency])).toEqual([
      ['2026-12-23', 'general', 'fortnightly'],
      ['2026-12-30', 'recycling', 'fortnightly'],
    ]);
    expect(() => parseAmberValleyCollections({ error: 'x' }, NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('PropertyLookupFeed')) {
        expect(String(init?.body)).toContain('srchText=ZZ1+1ZZ');
        return json(AV_PROPS);
      }
      if (u.includes('GetCollectionDetailsByUPRN?uprn=900000000001')) return json(AV_DETAILS);
      return html('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await amberValleyAdapter.lookupAddresses('zz11zz');
    expect(a).toHaveLength(2);
    expect(await amberValleyAdapter.getCollections(a[0])).toHaveLength(2);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(amberValleyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on a server error instead of returning []', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html('oops', { status: 500 })));
    await expect(amberValleyAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});

// ── Rushcliffe ───────────────────────────────────────────────────────────────

const RC_LOOKUP = [
  { Key: 'U900000000001', Value: '1 Test Street, Testtown, ZZ1 1ZZ' },
  { Key: 'U900000000002', Value: '2 Test Street, Testtown, ZZ1 1ZZ' },
];

const RC_FORM = `<form class="navbar-form" action="/search"><input type="text" name="s"></form>
<form id="edit-item" method="post" action="/RenderForm">
<input name="__RequestVerificationToken" type="hidden" value="tok&amp;1" />
<input type="hidden" name="FormGuid" value="00000000-0000-0000-0000-000000000000" id="form-guid" />
<input type="hidden" name="ObjectTemplateID" value="1242" />
<input type="hidden" name="Trigger" id="form-trigger" />
<input type="hidden" name="CurrentSectionID" id="current-section-id" value="1" />
<input name="FF3518" type="hidden" id="FF3518" />
<input name="FF3518-text" type="text" class="address-lookup-text form-control" id="FF3518-text" />
</form>`;

const RC_RESULT = `<div class="ss_confPanel ">Your collection details:<br /><br />
<b>Collection day</b><br />Your normal collection day is: <b>Tuesday</b>.<br /><br />
<b>Next collection days</b><br />
Your next <b>grey</b> bin collections will be <b>15/12/2026</b> and <b>29/12/2026</b><br />Your next <b>blue</b> bin collections will be <b>22/12/2026</b> and <b>05/01/2027</b><br />Your next <b>garden waste</b> bin collections will be <b>12/01/2027</b> and <b>12/01/2027</b><br />Your next <b>glass</b> (purple lid) bin collections will be <b>22/12/2026</b> and <b>02/02/2027</b><br /><br />
</div>`;

const RC_EMPTY = `<div class="ss_confPanel ">Your collection details:<br /><b>Collection day</b><br />Your normal collection day is: <b></b>.<br /><b>Next collection days</b><br /><br /></div>`;

describe('Rushcliffe', () => {
  it('flags that a schedule lookup submits the council form', () => {
    expect(RUSHCLIFFE_WRITES).toBe(true);
  });

  it('reads U-prefixed keys from the address lookup', () => {
    expect(parseRushcliffeAddresses(RC_LOOKUP, PC)).toEqual([
      { uprn: '900000000001', display: '1 Test Street, Testtown, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000000002', display: '2 Test Street, Testtown, ZZ1 1ZZ', postcode: PC },
    ]);
    expect(parseRushcliffeAddresses([], PC)).toEqual([]);
    expect(() => parseRushcliffeAddresses('nope', PC)).toThrow();
  });

  it('reads only the bin day form fields', () => {
    const f = readRushcliffeForm(RC_FORM);
    expect(f.__RequestVerificationToken).toBe('tok&1');
    expect(f.s).toBeUndefined();
    expect(() => readRushcliffeForm('<html></html>')).toThrow();
  });

  it('parses each bin line, drops past dates and duplicates', () => {
    const c = parseRushcliffeCollections(RC_RESULT, NOW);
    expect(c.map((x) => [x.date, x.bin_type, x.colour])).toEqual([
      ['2026-12-22', 'recycling', 'blue'],
      ['2026-12-22', 'glass', 'purple'],
      ['2026-12-29', 'general', 'grey'],
      ['2027-01-05', 'recycling', 'blue'],
      ['2027-01-12', 'garden', 'green'],
      ['2027-02-02', 'glass', 'purple'],
    ]);
  });

  it('returns [] for a property with no rounds and throws on other pages', () => {
    expect(parseRushcliffeCollections(RC_EMPTY, NOW)).toEqual([]);
    expect(() => parseRushcliffeCollections('<html>error</html>', NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/core/addresslookup')) return json(RC_LOOKUP);
      if (u.includes('/renderform?')) {
        return html(RC_FORM, { headers: { 'set-cookie': '__RequestVerificationToken=c1; path=/' } });
      }
      if (u.endsWith('/renderform/Form')) {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('FF3518')).toBe('U900000000001');
        expect(body.get('Trigger')).toBe('submit');
        expect((init?.headers as Record<string, string>).Cookie).toContain('__RequestVerificationToken=c1');
        return html(RC_RESULT);
      }
      return html('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await rushcliffeAdapter.lookupAddresses('zz1 1zz');
    expect(a).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0][1]?.body)).toContain('query=ZZ1+1ZZ');
    expect(await rushcliffeAdapter.getCollections(a[0])).toHaveLength(6);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(rushcliffeAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Newcastle-under-Lyme ─────────────────────────────────────────────────────

const NUL_LOOKUP = [
  { uprn: '900000000001', label: '1 Test Street, Testtown, ZZ1 1ZZ' },
  { uprn: '900000000002', label: '2 Test Street, Testtown, ZZ1 1ZZ' },
];

const NUL_RESULT = `<div class="bin-collection-results"><p>The address you selected is: 1 Test Street.</p>
<div class="bin-collection-results__tasks"><table class="data-table"><thead><tr><th>Date</th><th>Collection Type</th></tr></thead><tbody>
<tr><td>Thursday 17 December</td><td>Recycling<br>Food Waste<br></td></tr>
<tr><td>Thursday 24 December</td><td>
    Household Rubbish<br>
    Food Waste<br></td></tr>
<tr><td>Thursday 7 January</td><td>Garden Waste<br>Recycling<br></td></tr>
</tbody></table></div></div>`;

describe('Newcastle-under-Lyme', () => {
  it('maps addresses and ignores the empty placeholder row', () => {
    expect(parseNewcastleUnderLymeAddresses(NUL_LOOKUP, PC).map((a) => a.uprn)).toEqual([
      '900000000001',
      '900000000002',
    ]);
    expect(parseNewcastleUnderLymeAddresses([{ uprn: null, label: '' }], PC)).toEqual([]);
    expect(() => parseNewcastleUnderLymeAddresses({}, PC)).toThrow();
  });

  it('parses year-less rows, splits streams and drops past dates', () => {
    const c = parseNewcastleUnderLymeCollections(NUL_RESULT, NOW);
    expect(c.map((x) => [x.date, x.bin_type])).toEqual([
      ['2026-12-24', 'general'],
      ['2026-12-24', 'food'],
      ['2027-01-07', 'garden'],
      ['2027-01-07', 'recycling'],
    ]);
  });

  it('returns [] when the property has no schedule and throws on other pages', () => {
    expect(
      parseNewcastleUnderLymeCollections('<main>We have no collection information for this property</main>', NOW),
    ).toEqual([]);
    expect(() => parseNewcastleUnderLymeCollections('<html>error</html>', NOW)).toThrow();
  });

  it('runs the flow with fetch stubbed', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/bartec-ajax/ZZ1%201ZZ')) {
        expect(init?.method).toBe('POST');
        return json(NUL_LOOKUP);
      }
      if (u.includes('check-your-bin-day?uprn=900000000001')) return html(NUL_RESULT);
      return html('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await newcastleUnderLymeAdapter.lookupAddresses('zz1 1zz');
    expect(a).toHaveLength(2);
    expect(await newcastleUnderLymeAdapter.getCollections(a[0])).toHaveLength(4);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(newcastleUnderLymeAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── East Staffordshire ───────────────────────────────────────────────────────

const ES_FORM = '<form class="views-exposed-form" id="views-exposed-form-waste-collection-lookup-page-1"></form>';

function esSearch(ids: number[], next: boolean): string {
  const rows = ids
    .map(
      (id) =>
        `<div class="views-row"><span class="field-content"><a href="/bins-rubbish-recycling/collection-dates/${id}">${id - 900000000000} Test Street, Testtown</a></span></div>`,
    )
    .join('');
  const pager = next ? '<li class="pager__item pager__item--next"><a href="?page=1">Next</a></li>' : '';
  return `<div>${ES_FORM}<div class="view-content">${rows}</div>${pager}</div>`;
}

const ES_PROPERTY = `<div class="bin_collections"> <h1>Test Street, ZZ1 1ZZ</h1>
<div class="collection-next"> <h2><span class="subtitle">Your next collection:</span> Tuesday, 22nd December</h2>
<ul class="containers"><li class="grey bin"><div class="field field--name-name field__item">Grey Bin</div></li><li class="weekly food waste"><div class="field field--name-name field__item">Weekly Food Waste</div></li></ul></div>
<h2>Other collections</h2>
<li> Tuesday, 15th December <ul class="containers"><li class="grey bin"><div class="field__item">Grey Bin</div></li></ul></li>
<li> Tuesday, 29th December <ul class="containers"><li class="blue bag"><div class="field field--name-name field__item">Blue Bag</div></li><li class="blue bin"><div class="field field--name-name field__item">Blue Bin</div></li></ul></li>
<li> Tuesday, 26th January <ul class="containers"><li class="brown bin"><div class="field field--name-name field__item">Brown Bin</div></li></ul></li>
</div>`;

describe('East Staffordshire', () => {
  it('reads address links and the pager', () => {
    const p = parseEastStaffsSearch(esSearch([900000000001, 900000000002], true), PC);
    expect(p.addresses.map((a) => a.uprn)).toEqual(['900000000001', '900000000002']);
    expect(p.addresses[0].display).toBe('1 Test Street, Testtown');
    expect(p.hasNext).toBe(true);
    expect(parseEastStaffsSearch(`<div>${ES_FORM}</div>`, PC).addresses).toEqual([]);
    expect(() => parseEastStaffsSearch('<html>error</html>', PC)).toThrow();
  });

  it('parses dates and containers, merging a bag and bin in one stream', () => {
    const c = parseEastStaffsCollections(ES_PROPERTY, NOW);
    expect(c.map((x) => [x.date, x.bin_type, x.colour])).toEqual([
      ['2026-12-22', 'general', 'grey'],
      ['2026-12-22', 'food', 'unknown'],
      ['2026-12-29', 'recycling', 'blue'],
      ['2027-01-26', 'garden', 'brown'],
    ]);
    expect(c[2].notes).toBe('Blue Bag, Blue Bin');
    expect(() => parseEastStaffsCollections('<html>error</html>', NOW)).toThrow();
  });

  it('runs the flow across pages with fetch stubbed', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string) => {
      const u = new URL(String(url));
      if (u.pathname === '/bins-rubbish-recycling/collection-dates') {
        expect(u.searchParams.get('postal_code')).toBe(PC);
        return u.searchParams.get('page') === '1'
          ? html(esSearch([900000000003], false))
          : html(esSearch([900000000001, 900000000002], true));
      }
      if (u.pathname.endsWith('/900000000001')) return html(ES_PROPERTY);
      return html('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await eastStaffordshireAdapter.lookupAddresses('zz11zz');
    expect(a).toHaveLength(3);
    expect(await eastStaffordshireAdapter.getCollections(a[0])).toHaveLength(4);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', forbidden());
    await expect(eastStaffordshireAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
