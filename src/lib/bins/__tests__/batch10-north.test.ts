// Synthetic tests for the batch 10 northern adapters: Chorley, South Ribble,
// Wyre and Blaby. fetch is faked; nothing leaves the process. Postcodes,
// UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CHORLEY_FORM,
  SOUTH_RIBBLE_FORM,
  chorleyAdapter,
  parseXfpForm,
  parseXfpSchedule,
  southRibbleAdapter,
  xfpAddresses,
} from '../adapters/chorley-south-ribble';
import { parseWyreAddresses, parseWyreSchedule, wyreAdapter } from '../adapters/wyre';
import { blabyAdapter, parseBlabyAddresses, parseBlabySchedule } from '../adapters/blaby';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

function textRes(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── Chorley / South Ribble (Jadu XFP) ────────────────────────────────────────

const Q = 'qc0000000000000000000000000000000000000001';
const CALLBACK = '&#x7B;&quot;action&quot;&#x3A;&quot;ic&quot;,&quot;element&quot;&#x3A;&quot;' + Q + '&quot;&#x7D;';

function xfpPage(inner: string, token = 'tok.1'): string {
  return `<html><form class="site-search form" action="/site-search/results/"><input type="search" name="q"></form>
<form class="form form--block form--form-builder" method="post" action="/xfp/form/70">
<input type="hidden" name="__token" value="${token}" />
<input type="hidden" name="page" id="page" value="196" class="">
<input type="hidden" name="locale" id="locale" value="en_GB" class="">
<input class="form__field" id="${Q}_0_0" type="text" name="${Q}_0_0" value="" autocomplete="postal-code" required>
<button type="button" name="callback" value="${CALLBACK}" class="button btn--lookup">Lookup</button>
${inner}
<button class="button button--primary" type="submit" name="next" value="Next">Next</button>
</form></html>`;
}

const SELECT = `<select class="form__select" id="${Q}_1_0" name="${Q}_1_0" required>
<option value="" selected="selected">Please choose...</option>
<option value="900000000001" data-xfp="false">1 Example Road, Testtown</option>
<option value="900000000002" data-xfp="false">Flat 2, 3 Example Road &amp; Annexe</option>
<option value="111111" data-xfp="false">I cannot find my property</option>
</select>`;

const EMPTY_SELECT = `<select name="${Q}_1_0"><option value="">Please choose...</option>
<option value="111111">I cannot find my property</option></select>`;

const SR_TABLE = `<h2 class="form__heading">Please see your collection dates below</h2>
<table class="data-table data-table--bordered"><thead><tr><th>Collection</th><th>Next collection date</th></tr></thead><tbody>
<tr><td>Food Waste Collection</td><td>22/12/26</td></tr>
<tr><td>Recycling Collection Service</td><td>22/12/26</td></tr>
<tr><td>Refuse Collection Service</td><td>29/12/26</td></tr>
<tr><td>Garden Waste Collection</td><td>01/12/26</td></tr>
</tbody></table><div id="Wasteroundschedule" style="display: none;">D2 TueFort1</div>`;

describe('Chorley / South Ribble XFP parsing', () => {
  it('reads hidden fields, the postcode field and the decoded callback', () => {
    const state = parseXfpForm(xfpPage(''))!;
    expect(state.fields.__token).toBe('tok.1');
    expect(state.fields.page).toBe('196');
    expect(state.fields.q).toBeUndefined();
    expect(state.postcodeField).toBe(`${Q}_0_0`);
    expect(JSON.parse(state.callback!)).toEqual({ action: 'ic', element: Q });
    expect(state.selectName).toBeNull();
  });

  it('lists properties without the placeholder or "cannot find" rows', () => {
    const state = parseXfpForm(xfpPage(SELECT))!;
    expect(xfpAddresses(state, PC)).toEqual([
      { uprn: '900000000001', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000000002', display: 'Flat 2, 3 Example Road & Annexe', postcode: PC },
    ]);
    expect(xfpAddresses(parseXfpForm(xfpPage(EMPTY_SELECT))!, PC)).toEqual([]);
  });

  it('parses two-digit-year dates, drops past ones and maps South Ribble bins', () => {
    const out = parseXfpSchedule(SR_TABLE, SOUTH_RIBBLE_FORM, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'food', 'unknown'],
      ['2026-12-22', 'recycling', 'blue'],
      ['2026-12-29', 'general', 'grey'],
    ]);
  });

  it('maps Chorley service names to their bins', () => {
    const html = `<table class="data-table"><tbody>
<tr><td>Residual Waste Collection Service</td><td>23/12/26</td></tr>
<tr><td>Dry Mixed Recycling Collection Service</td><td>30/12/26</td></tr>
<tr><td>Paper and Card Collection Service</td><td>06/01/27</td></tr>
<tr><td>Garden Waste Collection Service</td><td>07/01/2027</td></tr></tbody></table>`;
    expect(parseXfpSchedule(html, CHORLEY_FORM, NOW).map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'general', 'green'],
      ['2026-12-30', 'recycling', 'blue'],
      ['2027-01-06', 'recycling', 'brown'],
      ['2027-01-07', 'garden', 'grey'],
    ]);
  });

  it('throws when the council answers "error" instead of a table', () => {
    const html = '<div id="Wasteroundschedule" style="display: none;">error</div>';
    expect(() => parseXfpSchedule(html, SOUTH_RIBBLE_FORM, NOW)).toThrow(/returned an error/);
    expect(() => parseXfpSchedule('<p>nothing</p>', SOUTH_RIBBLE_FORM, NOW)).toThrow(/no schedule table/);
  });
});

describe('Chorley / South Ribble adapters', () => {
  function stubForm(opts: { blockFirst?: boolean; select?: string } = {}) {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (method === 'GET') {
        if (opts.blockFirst) return textRes('Forbidden', 403);
        return textRes(xfpPage(''), 200, { 'set-cookie': 'PHPSESSID=s1; path=/' });
      }
      expect((init?.headers as Record<string, string>).Cookie).toBe('PHPSESSID=s1');
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('__token')).toBe('tok.1');
      if (body.get('callback')) {
        expect(body.get(`${Q}_0_0`)).toBe(PC);
        return textRes(xfpPage(opts.select ?? SELECT));
      }
      expect(body.get('next')).toBe('Next');
      expect(body.get(`${Q}_1_0`)).toBe('900000000002');
      return textRes(xfpPage(SR_TABLE));
    });
    vi.stubGlobal('fetch', fetchMock);
    return calls;
  }

  it('looks up addresses on the South Ribble form', async () => {
    const calls = stubForm();
    const out = await southRibbleAdapter.lookupAddresses('zz1  1zz');
    expect(out.map(a => a.uprn)).toEqual(['900000000001', '900000000002']);
    expect(calls.every(c => c.endsWith('/xfp/form/70'))).toBe(true);
  });

  it('returns [] when only "I cannot find my property" is offered', async () => {
    stubForm({ select: EMPTY_SELECT });
    await expect(chorleyAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('reads collections through the Next step on the Chorley form', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const calls = stubForm();
    const out = await chorleyAdapter.getCollections({ uprn: '900000000002', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
    expect(calls).toHaveLength(3);
    expect(calls.every(c => c.endsWith('/xfp/form/71'))).toBe(true);
  });

  it('throws when the property is no longer listed', async () => {
    stubForm();
    await expect(
      chorleyAdapter.getCollections({ uprn: '900000000009', display: 'x', postcode: PC }),
    ).rejects.toThrow(/no longer listed/);
  });

  it('rejects with LookupBlockedError on a 403 address lookup', async () => {
    stubForm({ blockFirst: true });
    await expect(southRibbleAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Wyre ──────────────────────────────────────────────────────────────────────

function wyreCard(name: string, date: string): string {
  return `<li class="list__item"><div class="boxed"><img alt="${name} collection">
<h3 class="bin-collection-tasks__heading"><span class="visually-hidden">Your next </span>${name}<span class="visually-hidden"> collection</span></h3>
<div class="bin-collection-tasks__content"><p class="bin-collection-tasks__day">Thursday</p>
<p class="bin-collection-tasks__date">${date}</p></div></div></li>`;
}

const WYRE_PAGE = `<div class="bin-collection-results"><ul class="list bin-collection-tasks">
${wyreCard('Food caddy', '24th December')}${wyreCard('Grey bin', '24th December')}
${wyreCard('Blue bin', '31st December')}${wyreCard('Green bin', '14th January')}
${wyreCard('Red bin', '17th December')}
<li class="list__item"><div class="boxed"><p class="bin-collection-tasks__link"><a href="#">Download collection calendar</a></p></div></li>
</ul></div>`;

describe('Wyre', () => {
  it('parses the address JSON', () => {
    const rows = [{ uprn: '900000000001', label: '1 Example Road' }, { uprn: 'x', label: 'bad' }, { uprn: 900000000002, label: '2 Example Road' }];
    expect(parseWyreAddresses(rows, PC).map(a => a.uprn)).toEqual(['900000000001', '900000000002']);
  });

  it('parses cards, infers the year and drops past dates', () => {
    const out = parseWyreSchedule(WYRE_PAGE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'food', 'unknown'],
      ['2026-12-24', 'general', 'grey'],
      ['2026-12-31', 'recycling', 'blue'],
      ['2027-01-14', 'garden', 'green'],
    ]);
  });

  it('returns [] for a property with no service and throws on an unknown page', () => {
    expect(parseWyreSchedule('<p>We have no collection information for this property.</p>', NOW)).toEqual([]);
    expect(() => parseWyreSchedule('<html>search form</html>', NOW)).toThrow(/no results/);
  });

  it('posts the postcode with the page script headers', async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://www.wyre.gov.uk/singlepoint_ajax/ZZ1%201ZZ');
      expect(init?.method).toBe('POST');
      expect((init?.headers as Record<string, string>)['X-Requested-With']).toBe('XMLHttpRequest');
      return textRes(JSON.stringify([{ uprn: '900000000001', label: '1 Example Road' }]));
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await wyreAdapter.lookupAddresses(PC);
    expect(out).toEqual([{ uprn: '900000000001', display: '1 Example Road', postcode: PC }]);
  });

  it('returns [] for an unknown postcode (404)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textRes('<title>Page not found</title>', 404)));
    await expect(wyreAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects with LookupBlockedError on a 403 address lookup', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textRes('Forbidden', 403)));
    await expect(wyreAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('reads collections by UPRN', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      expect(String(input)).toBe('https://www.wyre.gov.uk/bincollections?uprn=900000000001');
      return textRes(WYRE_PAGE);
    }));
    const out = await wyreAdapter.getCollections({ uprn: '900000000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
  });
});

// ── Blaby ─────────────────────────────────────────────────────────────────────

const BLABY_SEARCH = `<form action="" id="property-finder" method="get"></form>
<div class="link-panel-box"><div class="download-title">Select your address</div><ul>
<li><a href="set-location.php?ref=900000000001&redirect=collections&rememberloc="><strong>1 Example Road, Testtown,  ${PC}</strong></a></li>
<li><a href="set-location.php?ref=900000000002&redirect=collections&rememberloc="><strong>2 Example Road, Testtown,  ${PC}</strong></a></li>
</ul></div>`;

function blabyDate(date: string, bins: Array<[string, string]>): string {
  return `<div class="date_bins"><h3 class="collectiondate">${date}:</h3>${bins
    .map(([label, alt]) => `<a class="bintype" href="#"><img class="collection" src="x.png" alt="${alt}">${label}</a>`)
    .join('')}</div>`;
}

const BLABY_DATES = `<div class="monthlycaldates">
${blabyDate('17 December', [['Refuse', 'black bin']])}
${blabyDate('18 December', [['Refuse', 'black bin'], ['Food', 'food waste caddy']])}
${blabyDate('30 December', [['Recycling', 'green lidded bin']])}
${blabyDate('8 January', [['Food', 'food waste caddy'], ['Garden', 'brown bin']])}
${blabyDate('2 December', [['Refuse', 'black bin']])}
</div>`;

describe('Blaby', () => {
  it('parses address links', () => {
    expect(parseBlabyAddresses(BLABY_SEARCH, PC)).toEqual([
      { uprn: '900000000001', display: `1 Example Road, Testtown, ${PC}`, postcode: PC },
      { uprn: '900000000002', display: `2 Example Road, Testtown, ${PC}`, postcode: PC },
    ]);
    expect(parseBlabyAddresses('<div class="h2">No results found</div>', PC)).toEqual([]);
    expect(() => parseBlabyAddresses('<html>maintenance</html>', PC)).toThrow(/unexpected page/);
  });

  it('rolls the year forward across the list and drops past dates', () => {
    const out = parseBlabySchedule(BLABY_DATES, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'general', 'black'],
      ['2026-12-18', 'food', 'unknown'],
      ['2026-12-30', 'recycling', 'green'],
      ['2027-01-08', 'food', 'unknown'],
      ['2027-01-08', 'garden', 'brown'],
      ['2027-12-02', 'general', 'black'],
    ]);
  });

  it('returns [] for a property with no domestic service and throws on an unknown page', () => {
    expect(parseBlabySchedule('<p>No domestic refuse or recycling collection information available for this property.</p>', NOW)).toEqual([]);
    expect(() => parseBlabySchedule('<html></html>', NOW)).toThrow(/no date list/);
  });

  it('looks up addresses and rejects a 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textRes(BLABY_SEARCH)));
    await expect(blabyAdapter.lookupAddresses(PC)).resolves.toHaveLength(2);
    vi.stubGlobal('fetch', vi.fn(async () => textRes('Forbidden', 403)));
    await expect(blabyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('selects the property in a session and reads all dates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('set-location.php')) {
        expect(url).toContain('ref=900000000001');
        expect(init?.redirect).toBe('manual');
        return textRes('', 302, { location: '/collections', 'set-cookie': 'PHPSESSID=s2; path=/' });
      }
      expect((init?.headers as Record<string, string>).Cookie).toBe('PHPSESSID=s2');
      return textRes(BLABY_DATES);
    }));
    const out = await blabyAdapter.getCollections({ uprn: '900000000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(6);
    expect(calls[1]).toBe('https://my.blaby.gov.uk/collections-all-dates');
  });
});

it('applies South Ribble festive changes by service and skips the garden pause',()=>{
  const html = '<table class="data-table"><tbody>'+
    '<tr><td>Food</td><td>25/12/26</td></tr>'+
    '<tr><td>Refuse</td><td>25/12/26</td></tr>'+
    '<tr><td>Recycling</td><td>01/01/27</td></tr>'+
    '<tr><td>Garden</td><td>28/12/26</td></tr>'+
    '<tr><td>Garden</td><td>18/01/27</td></tr></tbody></table>';
  expect(parseXfpSchedule(html,SOUTH_RIBBLE_FORM,NOW).map(c=>c.date)).toEqual([
    '2026-12-23','2026-12-24','2026-12-30','2027-01-18',
  ]);
});
