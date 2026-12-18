// Synthetic tests for King's Lynn and West Norfolk, Welwyn Hatfield, Dartford
// and Stevenage. fetch is faked; nothing leaves the process. Postcodes, UPRNs
// and addresses are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LookupBlockedError } from '../parsing';
import {
  kingsLynnWestNorfolkAdapter,
  parseKlCollections,
  parseKlMatches,
} from '../adapters/kings-lynn-west-norfolk';
import { parseWhCollections, welwynHatfieldAdapter } from '../adapters/welwyn-hatfield';
import { dartfordAdapter, dartfordKey, parseDartfordCollections } from '../adapters/dartford';
import { stevenageAdapter, stevenageCollections } from '../adapters/stevenage';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function forbidden() {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
}

// ── King's Lynn and West Norfolk ──────────────────────────────────────────────

const KL_RESULTS = `<html><body><div id="address_results2"><p class="address_results_selectaddress">Select</p>
<p class="address_results_list"><a href=## onclick="send_address2(1);">1 Example Road, Testville, ZZ1 1ZZ</a><br>
<a href=## onclick="send_address2(2);">2 Example Road, Testville, ZZ1 1ZZ</a><br></p></div></body></html>`;

const KL_DATES = `<html><h2>Current collection dates</h2><div class="bin_master_dates_container">
<div class='bin_date_container'><h3 class='collectiondate'>Tuesday 15 December 2026:</h3><br>
<a href="/info/1/black_bin"><img alt="Black bin" src="black_bin.png"></a></div>
<div class='bin_date_container'><h3 class='collectiondate'>Friday 18 December 2026:</h3><br>
<a href="/info/2/brown_garden_waste_bin"><img alt="Brown bin" src="brown_bin.png"></a><a href="/info/3/black_bin"><img alt="Black bin" src="black_bin.png"></a></div>
<div class='bin_date_container'><h3 class='collectiondate'>Tuesday 29 December 2026:</h3><br>
<a href="/info/4/green_bin"><img alt="Green bin" src="green_bin.png"></a><br /><small>(Please note: collection on a different day due to public holiday)</small></div>
</div></html>`;

describe("King's Lynn and West Norfolk", () => {
  it('reads session-indexed matches', () => {
    expect(parseKlMatches(KL_RESULTS)).toEqual([
      { index: '1', display: '1 Example Road, Testville, ZZ1 1ZZ' },
      { index: '2', display: '2 Example Road, Testville, ZZ1 1ZZ' },
    ]);
  });

  it('parses upcoming dates and maps bin colours', () => {
    const out = parseKlCollections(KL_DATES, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'garden', 'brown'],
      ['2026-12-18', 'general', 'black'],
      ['2026-12-29', 'recycling', 'green'],
    ]);
  });

  it('returns [] for a recognised property with no rounds, throws on an unknown page', () => {
    expect(parseKlCollections('<h2>Displaying information near:</h2>', NOW)).toEqual([]);
    expect(() => parseKlCollections('<html>nothing</html>', NOW)).toThrow();
  });

  it('only resolves the selected match, once', async () => {
    const selected:string[]=[];
    const seenCookies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('results.php')) {
        expect(new URLSearchParams(String(init?.body)).get('address')).toBe(PC);
        return new Response(KL_RESULTS, { status: 200, headers: { 'set-cookie': 'PHPSESSID=abc; path=/' } });
      }
      if (url.includes('index.php?id=')) {
        const id = new URL(url).searchParams.get('id');
        selected.push(String(id));
        return new Response(null, {
          status: 302,
          headers: { location: '/mynearest', 'set-cookie': `bcklwn_uprn=00010000000${id}; path=/` },
        });
      }
      seenCookies.push(String((init?.headers as Record<string, string>)?.Cookie));
      return new Response(KL_DATES, { status: 200 });
    }));
    const addresses = await kingsLynnWestNorfolkAdapter.lookupAddresses('zz1 1zz');
    expect(selected).toEqual([]);
    expect(addresses).toHaveLength(2);
    const cols = await kingsLynnWestNorfolkAdapter.getCollections(addresses[0]);
    expect(cols).toHaveLength(3);
    expect(selected).toEqual(['1']);
    expect(seenCookies[0]).toBe('bcklwn_uprn=000100000001');
  });

  it('returns [] when the council cannot identify the postcode', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response('<p>We\'re sorry, we could not identify your address from the details provided.</p>', { status: 200 })));
    await expect(kingsLynnWestNorfolkAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects when the address lookup gets a 403', async () => {
    forbidden();
    await expect(kingsLynnWestNorfolkAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Welwyn Hatfield ──────────────────────────────────────────────────────────

const WH_CALLBACK = '{&quot;action&quot;:&quot;ic&quot;,&quot;element&quot;:&quot;qpc&quot;}';
const whForm = (inner: string) => `<html><form class="form form--block form--form-builder" method="post" action="/xfp/form/214">
<input type="hidden" name="__token" value="tok1" /><input type="hidden" name="page" value="492">${inner}</form></html>`;
const WH_START = whForm(`<input type="text" name="qpc_0_0" value=""><button type="submit" name="callback" value="${WH_CALLBACK}">Lookup</button>`);
const WH_SELECT = whForm(`<input type="text" name="qpc_0_0" value="${PC}">
<select name="qpc_1_0"><option value="">Select</option><option value="100000001">1 Example Road, Testville, ${PC}</option>
<option value="100000002">2 Example Road, Testville, ${PC}</option></select><button name="next" value="Next">Next</button>`);
const WH_RESULT = whForm(`<div class="editor"><p>Address: 1 Example Road</p><p><table class=""><thead><tr><th>Service</th><th>Next collection</th></tr></thead><tbody>
<tr><td>Domestic Waste Collection Service</td><td>Friday 18 December 2026</td></tr>
<tr><td>Recycling Collection Service</td><td>Tuesday 15 December 2026</td></tr>
<tr><td>Food Waste Collection Service</td><td>Friday 18 December 2026</td></tr></tbody></table></p></div>`);

describe('Welwyn Hatfield', () => {
  it('parses the next-collection table, dropping past dates', () => {
    const out = parseWhCollections(WH_RESULT, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-18', 'general'],
      ['2026-12-18', 'food'],
    ]);
  });

  it('runs the XFP form flow', async () => {
    const posts: URLSearchParams[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: string | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = new URLSearchParams(String(init.body));
        posts.push(body);
        expect(body.get('__token')).toBe('tok1');
        return new Response(body.get('next') ? WH_RESULT : WH_SELECT, { status: 200 });
      }
      return new Response(WH_START, { status: 200, headers: { 'set-cookie': 'sess=1; path=/' } });
    }));
    const addresses = await welwynHatfieldAdapter.lookupAddresses(PC);
    expect(addresses).toEqual([
      { uprn: '100000001', display: '1 Example Road, Testville', postcode: PC },
      { uprn: '100000002', display: '2 Example Road, Testville', postcode: PC },
    ]);
    expect(posts[0].get('qpc_0_0')).toBe(PC);
    expect(posts[0].get('callback')).toContain('"action":"ic"');
    const cols = await welwynHatfieldAdapter.getCollections(addresses[0]);
    expect(cols.map(c => c.bin_type)).toEqual(['general', 'food']);
    expect(posts.at(-1)?.get('qpc_1_0')).toBe('100000001');
  });

  it('rejects when the address lookup gets a 403', async () => {
    forbidden();
    await expect(welwynHatfieldAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Dartford ─────────────────────────────────────────────────────────────────

const ebPage = (inner: string) => `<html><form action="WS_CHECK_COLLECTIONS.eb?ebz=1_1" method="post" name="RW">
<input type="hidden" name="formid" value="/WS_CHECK_COLLECTIONS"><input type="hidden" name="ebs" value="1_1">
<input data-ebv-type="F" type="hidden" name="PAGE:E.h" value="">
<input title="Postcode:" type="text" name="CTRL:pc:_:A" value="">
<input type="submit" name="CTRL:find:_" value="Find"><input type="submit" name="CTRL:quit:_" value="&lt; Quit">
${inner}<input type="hidden" name="HID:inputs" value="x"></form></html>`;
const OPT1 = `1 Example Road Testville Kent ${PC} `;
const OPT2 = `2 Example Road Testville Kent ${PC} `;
const DF_START = ebPage('');
const DF_SELECT = ebPage(`<select name="CTRL:addr:_:A" data-ebv-changeaction="CTRL:addr:_:B.h"><option value="">Select</option>
<option value="${OPT1}">${OPT1}</option><option value="${OPT2}">${OPT2}</option></select><input type="hidden" name="CTRL:addr:_:B.h">`);
const dfRow = (type: string, date: string, img: string) => `<tr><td data-x="1"><img src="DBC_IMAGES/${img}" alt=""></td>
<td data-eb-colheader="Collection Type"><div>${type}</div></td><td data-eb-colheader="Day"><div>Day</div></td>
<td data-eb-colheader="Date"><div>${date}</div></td><td data-eb-colheader="Round"><div>R1</div></td></tr>`;
const DF_TABLE = `<table><thead><tr><th></th><th>Collection Type</th><th>Day</th><th>Date</th><th>Round</th></tr></thead><tbody>
${dfRow('REFUSE', '15/12/2026', 'GREEN_BIN.JPG')}${dfRow('FOOD', '18/12/2026', 'Food_Caddy.bmp')}
${dfRow('RECYCLING', '18/12/2026', 'GREY_BIN.JPG')}${dfRow('REFUSE', '29/12/2026', 'GREEN_BIN.JPG')}</tbody></table>`;

describe('Dartford', () => {
  it('parses the collections table with colours from the bin images', () => {
    const out = parseDartfordCollections(DF_TABLE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'food', 'unknown'],
      ['2026-12-18', 'recycling', 'grey'],
      ['2026-12-29', 'general', 'green'],
    ]);
  });

  it('runs the Ebase flow, keying addresses by a hash of the option', async () => {
    const posts: URLSearchParams[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') {
        const body = new URLSearchParams(String(init.body));
        posts.push(body);
        return new Response(null, { status: 302, headers: { location: body.get('CTRL:addr:_:B.h') ? 'WS_CHECK_COLLECTIONS.eb?view=result' : 'WS_CHECK_COLLECTIONS.eb?view=select' } });
      }
      if (url.endsWith('view=select')) return new Response(DF_SELECT, { status: 200 });
      if (url.endsWith('view=result')) return new Response(DF_SELECT + DF_TABLE, { status: 200 });
      if (!url.includes('?')) return new Response(null, { status: 302, headers: { location: 'WS_CHECK_COLLECTIONS.eb?ebz=1_1', 'set-cookie': 'JSESSIONID=x; path=/' } });
      return new Response(DF_START, { status: 200 });
    }));
    const addresses = await dartfordAdapter.lookupAddresses(PC);
    expect(addresses.map(a => a.display)).toEqual(['1 Example Road Testville Kent', '2 Example Road Testville Kent']);
    expect(addresses[1].uprn).toBe(dartfordKey(OPT2));
    expect(addresses[1].uprn).toMatch(/^dfd-[0-9a-f]{24}$/);
    expect(posts[0].get('CTRL:pc:_:A')).toBe(PC);
    expect(posts[0].get('CTRL:find:_')).toBe('Find');
    expect(posts[0].has('CTRL:quit:_')).toBe(false);

    const cols = await dartfordAdapter.getCollections(addresses[1]);
    expect(cols).toHaveLength(3);
    const last = posts.at(-1)!;
    expect(last.get('CTRL:addr:_:A')).toBe(OPT2);
    expect(last.get('CTRL:addr:_:B.h')).toBe('T');
  });

  it('returns [] when the form offers no addresses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(DF_START, { status: 200 })));
    await expect(dartfordAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects when the address lookup gets a 403', async () => {
    forbidden();
    await expect(dartfordAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Stevenage ────────────────────────────────────────────────────────────────

const rows = (r: unknown) => JSON.stringify({ integration: { transformed: { rows_data: r } } });

describe('Stevenage', () => {
  it('parses schedule rows, trimming whitespace and dropping past dates', () => {
    const out = stevenageCollections([
      { bintype: '\n\t\tGeneral waste\n\t', collectiondate: 'Tuesday 15 December 2026' },
      { bintype: '\n\t\tRecycling\n\t', collectiondate: 'Saturday 19 December 2026' },
      { bintype: 'Food waste', collectiondate: 'Saturday 19 December 2026' },
    ], NOW);
    expect(out.map(c => [c.date, c.bin_type, c.notes])).toEqual([
      ['2026-12-19', 'recycling', 'Recycling'],
      ['2026-12-19', 'food', 'Food waste'],
    ]);
  });

  it('runs the AchieveForms lookups', async () => {
    const bodies: Record<string, Record<string, { value: string }>> = {};
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.includes('isauthenticated')) {
        return new Response(JSON.stringify({ 'auth-session': 'sid1' }), { status: 200, headers: { 'set-cookie': 'AWSALB=x; path=/' } });
      }
      const id = url.searchParams.get('id')!;
      expect(url.searchParams.get('sid')).toBe('sid1');
      bodies[id] = JSON.parse(String(init?.body)).formValues['Section 1'];
      if (id === '5bacaad975c70') {
        return new Response(rows({
          0: { display: '1 Example Road, Testville', house: '1', street: 'Example Road', town: 'Testville', postcode: PC, uprn: '000100000001' },
          1: { display: '2 Example Road, Testville', uprn: '000100000002' },
        }), { status: 200 });
      }
      if (id === '5e55337a540d4') return new Response(rows({ 0: { token: 'tkn' } }), { status: 200 });
      return new Response(rows({ 0: { bintype: 'General waste', collectiondate: 'Saturday 19 December 2026' } }), { status: 200 });
    }));
    const addresses = await stevenageAdapter.lookupAddresses(PC);
    expect(addresses.map(a => a.uprn)).toEqual(['100000001', '100000002']);
    expect(bodies['5bacaad975c70'].postcode_search.value).toBe(PC);
    const cols = await stevenageAdapter.getCollections(addresses[0]);
    expect(cols).toEqual([{ bin_type: 'general', date: '2026-12-19', colour: 'unknown', frequency: 'unknown', notes: 'General waste' }]);
    const sched = bodies['64ba8cee353e6'];
    expect(sched.token.value).toBe('tkn');
    expect(sched.LLPGUPRN.value).toBe('000100000001');
    expect(sched.MinimumDateLookAhead.value).toBe('2026-12-17');
  });

  it('rejects when the address lookup gets a 403', async () => {
    forbidden();
    await expect(stevenageAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
