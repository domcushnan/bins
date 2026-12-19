// Synthetic tests for the Basingstoke and Deane, Adur, Worthing and Exeter
// adapters. fetch is faked; nothing leaves the process. Postcodes, UPRNs and
// addresses are made up.
import {collectionLabel} from '../collection-label';
import {withStandardContainers} from '../containers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adurAdapter,
  parseAddressPage,
  parseSchedulePage,
  worthingAdapter,
} from '../adapters/adur-worthing';
import {
  basingstokeDeaneAdapter,
  hiddenFields,
  parseAddressResults,
  parseSchedule,
} from '../adapters/basingstoke-deane';
import { exeterAdapter, parseResults, rowsToAddresses } from '../adapters/exeter';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function freezeDate() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

// ── Adur & Worthing ──────────────────────────────────────────────────────────

const AW_ADDRESS_PAGE = `<html><form action="/bin-day/" method="get">
<select size="5" id="brlu-selected-address" name="brlu-selected-address" required>
<option value="900000000001">1 EXAMPLE ROAD SAMPLETOWN ${PC}</option>
<option value="900000000002">FLAT 2 3 EXAMPLE ROAD SAMPLETOWN ${PC}</option>
<option value="900000000001">1 EXAMPLE ROAD SAMPLETOWN ${PC}</option>
</select></form></html>`;

const AW_NO_RESULTS = '<html><p>Sorry no results for the supplied postcode provided.</p></html>';

const awRow = (title: string, lid: string, freq: string, dates: string[]) =>
  `<div class="bin-collection-listing-row row"><div class="col-md-12"><h2 class="mt-2">${title}</h2>` +
  `<p><img src="/x.png" alt="x"/> ${lid}</p><p><strong>Frequency:</strong> ${freq}</p>` +
  `<p><strong>Next collection dates:</strong><br/>${dates.join('<br/>')}</p>` +
  '<div class="alert"><p>The collection for this road was scheduled for Monday 14th December.</p></div></div></div>';

const AW_SCHEDULE = `<html><div class="bin-collection-listing my-5">${[
  awRow('General rubbish', 'Grey bin lid', 'Fortnightly collections', ['Wednesday 16th December', 'Wednesday 30th December', 'Thursday 14th January']),
  awRow('Recycling', 'Blue bin lid', 'Fortnightly collections', ['Monday 21st December']),
  awRow('Food waste', 'Orange caddy lid', 'Weekly collections', ['Monday 21st December']),
].join('')}</div></html>`;

describe('Adur & Worthing parsing', () => {
  it('reads addresses from the select and dedupes UPRNs', () => {
    const out = parseAddressPage(AW_ADDRESS_PAGE, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000000001', '900000000002']);
    expect(out[0].display).toBe(`1 Example Road Sampletown ${PC}`);
    expect(out[0].postcode).toBe(PC);
  });

  it('returns [] for the no-results message and throws on an unknown page', () => {
    expect(parseAddressPage(AW_NO_RESULTS, PC)).toEqual([]);
    expect(() => parseAddressPage('<html>maintenance</html>', PC)).toThrow();
  });

  it.each(['E07000223','E07000229'])('keeps the lid separate from the body for %s',gss_code=>{
    const {collections}=withStandardContainers({gss_code,collections:parseSchedulePage(AW_SCHEDULE,NOW)});
    expect(collections.map(c=>collectionLabel(gss_code,c))).toEqual([
      'Recycling · Blue bin lid','Food waste · Orange caddy lid',
      'General rubbish · Grey bin lid','General rubbish · Grey bin lid']);
    expect(collections.every(c=>c.standardContainers?.[0].colour===null)).toBe(true);
    const ambiguous=awRow('Garden waste','Black bin with green lid','Weekly',['Monday 21st December']);
    const undated=awRow('Food waste','Orange bin lid','Weekly',[]);
    const visits=parseSchedulePage(ambiguous+undated,NOW);
    expect(visits).toHaveLength(1);
    expect(visits[0].colour).toBe('unknown');
    expect(collectionLabel(gss_code,visits[0])).toBe('Garden waste');
  });

  it('parses year-less dates, drops past ones and maps types and colours', () => {
    const out = parseSchedulePage(AW_SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-21', 'recycling', 'blue', 'fortnightly'],
      ['2026-12-21', 'food', 'orange', 'weekly'],
      ['2026-12-30', 'general', 'grey', 'fortnightly'],
      ['2027-01-14', 'general', 'grey', 'fortnightly'],
    ]);
  });

  it('throws when the schedule page has no service rows', () => {
    expect(() => parseSchedulePage('<html>error</html>', NOW)).toThrow();
  });
});

describe('adurAdapter / worthingAdapter', () => {
  it('looks up addresses then collections with GET forms', async () => {
    freezeDate();
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      urls.push(url.toString());
      if (url.searchParams.get('brlu-address-postcode') === PC) return new Response(AW_ADDRESS_PAGE);
      if (url.searchParams.get('brlu-selected-address') === '900000000002') return new Response(AW_SCHEDULE);
      return new Response('not found', { status: 404 });
    }));
    const addresses = await worthingAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    const cols = await adurAdapter.getCollections(addresses[1]);
    expect(cols).toHaveLength(4);
    expect(urls.every(u => u.startsWith('https://www.adur-worthing.gov.uk/bin-day/?'))).toBe(true);
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('err', { status: 503 })));
    await expect(adurAdapter.lookupAddresses(PC)).rejects.toThrow(/503/);
  });
});

// ── Basingstoke and Deane ────────────────────────────────────────────────────

const BAS_START = `<html>
<form action="/search" method="post" id="cludo-search-form"><input type="hidden" name="task" value="search"></form>
<form method="post" action="./rte.aspx?id=1270" id="aspnetform">
<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="vs&amp;1" />
<input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="ev1" />
<input name="rteelem$ctl03$gapAddress$txtStage1_SearchValue" type="text" />
</form>
<form class="fbf" id="fbf"><input type="hidden" name="wfbtask" value="submit"></form></html>`;

const BAS_RESULTS = `<html><form id="aspnetform">
<select size="7" name="rteelem$ctl03$gapAddress$lstStage2_SearchResults" id="rteelem_ctl03_gapAddress_lstStage2_SearchResults">
<option value="UPRN:900000000011">1 Example Road, Sampletown, ${PC}</option>
<option value="UPRN:900000000012">2 Example Road, Sampletown, ${PC}</option>
</select></form></html>`;

const basPanel = (id: string, title: string, freq: string, items: string[]) =>
  `<div id="rteelem_ctl03_pnlCollections_${id}" class="service"><h2>${title}</h2>` +
  `<div class="text"><p>Your waste is collected <strong>${freq}</strong>, normally on <strong>Friday</strong>.</p>` +
  `<ul>${items.join('')}</ul></div></div>`;

const BAS_SCHEDULE = `<html><div id="rteelem_ctl03_upnlOutput">${[
  basPanel('Refuse', 'Waste collection dates', 'fortnightly', [
    '<li>Friday, 11 December 2026</li>',
    '<li class="amended">Monday, 28 December 2026 (Christmas and New Year rescheduling)</li>',
  ]),
  basPanel('Recycling', 'Recycling collection dates', 'fortnightly', ['<li>Friday, 18 December 2026</li>']),
  basPanel('GardenWaste', 'Garden waste collection dates', 'fortnightly', ['<li>Friday, 08 January 2027</li>']),
  basPanel('Food', 'Food waste collection dates', 'weekly', ['<li>Friday, 18 December 2026</li>']),
].join('')}</div></html>`;

describe('Basingstoke parsing', () => {
  it('takes hidden fields from the WebForms form only', () => {
    expect(hiddenFields(BAS_START)).toEqual({ __VIEWSTATE: 'vs&1', __EVENTVALIDATION: 'ev1' });
  });

  it('reads UPRN options, returns [] for no results, throws otherwise', () => {
    const out = parseAddressResults(BAS_RESULTS, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000000011', '900000000012']);
    expect(out[0].display).toBe(`1 Example Road, Sampletown, ${PC}`);
    expect(parseAddressResults('<p>Your search returned no results.</p>', PC)).toEqual([]);
    expect(() => parseAddressResults('<html></html>', PC)).toThrow();
  });

  it('parses panels, keeps future dates and notes rescheduling', () => {
    const out = parseSchedule(BAS_SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-18', 'recycling', 'green', 'fortnightly'],
      ['2026-12-18', 'food', 'green', 'weekly'],
      ['2026-12-28', 'general', 'grey', 'fortnightly'],
      ['2027-01-08', 'garden', 'brown', 'fortnightly'],
    ]);
    expect(out[2].notes).toMatch(/Christmas and New Year rescheduling/);
  });

  it("throws on the council's own lookup error box or a page without panels", () => {
    expect(() => parseSchedule('<p>There was an error when trying to look up your collection details</p>', NOW)).toThrow();
    expect(() => parseSchedule('<html>form only</html>', NOW)).toThrow();
  });
});

describe('basingstokeDeaneAdapter', () => {
  it('posts the postcode search and reads the schedule via the UPRN cookie', async () => {
    freezeDate();
    const seen: { method: string; url: string; body?: URLSearchParams; cookie?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seen.push({
        method, url,
        body: method === 'POST' ? new URLSearchParams(String(init?.body)) : undefined,
        cookie: headers.Cookie,
      });
      if (method === 'POST') return new Response(BAS_RESULTS);
      if (headers.Cookie?.includes('WhenAreMyBinsCollected=900000000012')) return new Response(BAS_SCHEDULE);
      return new Response(BAS_START);
    }));

    const addresses = await basingstokeDeaneAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    const post = seen.find(s => s.method === 'POST')!;
    expect(post.url).toBe('https://www.basingstoke.gov.uk/rte.aspx?id=1270');
    expect(post.body?.get('rteelem$ctl03$gapAddress$txtStage1_SearchValue')).toBe(PC);
    expect(post.body?.get('__VIEWSTATE')).toBe('vs&1');
    expect(post.body?.has('wfbtask')).toBe(false);

    const cols = await basingstokeDeaneAdapter.getCollections(addresses[1]);
    expect(cols.map(c => c.bin_type)).toEqual(['recycling', 'food', 'general', 'garden']);
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })));
    await expect(basingstokeDeaneAdapter.lookupAddresses(PC)).rejects.toThrow(/403/);
  });
});

// ── Exeter ───────────────────────────────────────────────────────────────────

const EX_RESULTS =
  "<h2>Refuse collection</h2><p>Your next refuse collection will be on</p><h3><img src='/b.jpg' alt='Black bin' class='binicon'/>Thursday, 31st December 2026</h3>" +
  "<h2>Recycling collection</h2><p>Your next recycling collection will be on</p><h3><img src='/g.jpg' alt='Green bin' class='binicon'/>Tuesday, 22nd December 2026</h3>" +
  "<h2>Garden waste collection</h2><img src='/br.jpg' alt='Brown bin' class='binicon'/><a href='/x'>Sign up now</a>" +
  "<h2>Food waste collection</h2><p>Your next food waste collection will be on</p><h3><img src='/f.png' alt='Food caddy' class='binicon'/>Tuesday, 15th December 2026</h3>";

const EX_ROWS = [
  { label: `1 Example Road,  Sampletown,  Exeter,  ${PC}`, UPRN: '900000000021', Results: EX_RESULTS },
  { label: `2 Example Road,  Sampletown,  Exeter,  ${PC}`, UPRN: '900000000022', Results: EX_RESULTS },
  { label: '9 Other Street,  Exeter,  ZZ9 9ZZ', UPRN: '900000000029', Results: EX_RESULTS },
];

describe('Exeter parsing', () => {
  it('keeps rows for the searched postcode only', () => {
    const out = rowsToAddresses(EX_ROWS, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000000021', '900000000022']);
    expect(out[0].display).toBe(`1 Example Road, Sampletown, Exeter, ${PC}`);
  });

  it('parses next dates per service and skips unsubscribed or past ones', () => {
    const out = parseResults(EX_RESULTS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'recycling', 'green'],
      ['2026-12-31', 'general', 'black'],
    ]);
  });
});

describe('exeterAdapter', () => {
  it('searches by postcode and fetches one property by UPRN', async () => {
    freezeDate();
    const urls: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      urls.push(url);
      if (url.searchParams.get('qsource') === 'UPRN') {
        return Response.json(EX_ROWS.filter(r => r.UPRN === url.searchParams.get('term')));
      }
      return Response.json(url.searchParams.get('term') === PC ? EX_ROWS : []);
    }));
    const addresses = await exeterAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    const cols = await exeterAdapter.getCollections(addresses[1]);
    expect(cols).toHaveLength(2);
    expect(urls[1].searchParams.get('term')).toBe('900000000022');
    expect(urls.every(u => u.origin === 'https://exeter.gov.uk')).toBe(true);
  });

  it('throws on a non-JSON reply and on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>oops</html>')));
    await expect(exeterAdapter.lookupAddresses(PC)).rejects.toThrow(/unexpected/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('err', { status: 500 })));
    await expect(exeterAdapter.lookupAddresses(PC)).rejects.toThrow(/500/);
  });
});
