// Synthetic tests for the batch 5 south-east adapters (Horsham, Reigate and
// Banstead, Elmbridge, Tonbridge and Malling). fetch is faked; nothing leaves
// the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { horshamAdapter, parseAddressOptions, parseCalendar } from '../adapters/horsham';
import {
  parseCalendarHtml,
  reigateBansteadAdapter,
  rowsToAddresses as reigateRowsToAddresses,
} from '../adapters/reigate-banstead';
import {
  elmbridgeAdapter,
  rowsToAddresses as elmbridgeRowsToAddresses,
  rowsToCollections as elmbridgeRowsToCollections,
} from '../adapters/elmbridge';
import {
  optionsToAddresses,
  parseCollectionsTable,
  parseXfpPage,
  tonbridgeMallingAdapter,
} from '../adapters/tonbridge-malling';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function useNow() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

function lookupJson(rows: unknown) {
  return JSON.stringify({ status: 'done', integration: { transformed: { rows_data: rows } } });
}

// ── Horsham ─────────────────────────────────────────────────────────────────

const HORSHAM_SEARCH = `<html><body><FORM action="cal_details.asp" method="post">
<select onchange="this.form.submit()" name="uprn" size="20">
  <option value="" selected="selected" disabled="disabled">Select</option>
  <option value='900000001'>
    1 Example Road Sampletown West Sussex ZZ1 1ZZ
  </option>
  <option value='900000002'>
    2 Example Road Sampletown West Sussex ZZ1 1ZZ
  </option>
</select></FORM></body></html>`;

function horshamRow(day: string, date: string, items: Array<[string, string]>, bold = false) {
  const lis = items
    .map(([c, t]) => `<li><span aria-hidden='true' class='bullet ${c}'></span><span class='text'>${t}</span>&nbsp;</li>`)
    .join('');
  const wrap = (s: string) => (bold ? `<strong>${s}</strong>` : s);
  return `<tr><td class='ApplicationDetail'>${wrap(day)}</td><td class='ApplicationDetail'>${wrap(date)}</td>` +
    `<td class='ApplicationDetail'>${wrap(`<ul class='accessible-bullets'>${lis}</ul>`)}</td></tr>`;
}

const HORSHAM_CALENDAR = `<html><body><table class='collectionDates' />
<thead><tr><th>DAY</th><th>DATE</th><th>COLLECTION TYPE</th></tr></thead>
${horshamRow('Thursday', '17/12/2026', [['green', 'Green Bin for Refuse and Non-Recycling'], ['orange', 'Orange-Top Bin for Food Waste']])}
${horshamRow('Thursday', '24/12/2026', [['blue', 'Blue-Top Bin for Recycling'], ['orange', 'Orange-Top Bin for Food Waste']])}
${horshamRow('Saturday (Christmas Schedule)', '02/01/2027', [['green', 'Green Bin for Refuse and Non-Recycling'], ['brown', 'Brown-Top Bin for Garden Waste']], true)}
</table></body></html>`;

describe('Horsham', () => {
  it('parses the address select and strips the postcode', () => {
    const out = parseAddressOptions(HORSHAM_SEARCH, PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road Sampletown West Sussex', postcode: PC },
      { uprn: '900000002', display: '2 Example Road Sampletown West Sussex', postcode: PC },
    ]);
  });

  it('returns [] for "no records found" and throws on an unexpected page', () => {
    expect(parseAddressOptions('<p>Sorry, no records found.</p>', PC)).toEqual([]);
    expect(() => parseAddressOptions('<html>maintenance</html>', PC)).toThrow(/unexpected/);
  });

  it('parses the calendar, drops past rows and flags changed dates', () => {
    const out = parseCalendar(HORSHAM_CALENDAR, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'recycling', 'blue'],
      ['2026-12-24', 'food', 'orange'],
      ['2027-01-02', 'general', 'green'],
      ['2027-01-02', 'garden', 'brown'],
    ]);
    expect(out[2].notes).toMatch(/changed date/);
  });

  it('runs the two-post flow', async () => {
    useNow();
    const bodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      bodies.push(String(init?.body));
      if (url.endsWith('/cal2.asp')) return new Response(HORSHAM_SEARCH, { status: 200 });
      if (url.endsWith('/cal_details.asp')) return new Response(HORSHAM_CALENDAR, { status: 200 });
      return new Response('nope', { status: 404 });
    }));
    const addrs = await horshamAdapter.lookupAddresses('zz1 1zz');
    expect(addrs).toHaveLength(2);
    const cols = await horshamAdapter.getCollections(addrs[0]);
    expect(cols).toHaveLength(4);
    expect(bodies[0]).toContain('App=ZZ1+1ZZ');
    expect(bodies[1]).toBe('uprn=900000001');
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('err', { status: 500 })));
    await expect(horshamAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });
});

// ── Reigate and Banstead ────────────────────────────────────────────────────

function rbDay(heading: string, items: Array<[string, string]>) {
  const lis = items
    .map(([alt, name]) => `<li><div><img src="x.png" alt="${alt}"/><span style="font-weight:bold;">\n${name}\n</span></div></li>`)
    .join('');
  return `<div><div><h3 style="margin:0;">\n${heading}\n</h3></div><div><ul>${lis}</ul></div></div>`;
}

const RB_ROOT =
  rbDay('Thursday 17 December 2026', [['Picture of a 23 litre green external food caddy', 'Food waste']]) +
  rbDay('Thursday 24 December 2026', [
    ['Picture of a 23 litre green external food caddy', 'Food waste'],
    ['Picture of a 55 litre black paper and card recycling box', 'Paper and cardboard'],
    ['Picture of a 240 litre brown garden waste bin', 'Garden waste'],
  ]) +
  rbDay('Saturday 2 January 2027', [
    ['Picture of a 240 litre blue mixed recycling bin', 'Mixed recycling'],
    ['Picture of a 180 litre grey refuse bin', 'Refuse'],
  ]);

describe('Reigate and Banstead', () => {
  it('maps address rows', () => {
    const rows = [
      { display: '1 Example Road, Sampletown', name: '90000001', uprn: '90000001', postcode: PC },
      { display: '1 Example Road, Sampletown', name: '90000001', uprn: '90000001', postcode: PC },
      { display: '', name: '90000002', uprn: '90000002' },
    ];
    expect(reigateRowsToAddresses(rows, PC)).toEqual([
      { uprn: '90000001', display: '1 Example Road, Sampletown', postcode: PC },
    ]);
  });

  it('parses the calendar fragment, keeping paper and mixed recycling separately', () => {
    const out = parseCalendarHtml(RB_ROOT, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.notes])).toEqual([
      ['2026-12-24', 'food', 'green', 'Food waste'],
      ['2026-12-24', 'recycling', 'black', 'Paper and cardboard'],
      ['2026-12-24', 'garden', 'brown', 'Garden waste'],
      ['2027-01-02', 'recycling', 'blue', 'Mixed recycling'],
      ['2027-01-02', 'general', 'grey', 'Refuse'],
    ]);
  });

  it('runs the form lookups with ISO date bounds', async () => {
    useNow();
    const seen: Array<{ id: string; values: Record<string, { value: string }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/authapi/isauthenticated') {
        return new Response(JSON.stringify({ 'auth-session': 'sid123' }), { status: 200 });
      }
      if (url.pathname === '/apibroker/runLookup') {
        expect(url.searchParams.get('sid')).toBe('sid123');
        const id = url.searchParams.get('id') ?? '';
        const body = JSON.parse(String(init?.body));
        seen.push({ id, values: body.formValues['Section 1'] });
        if (id === '592fe826d4611') {
          return new Response(lookupJson({ 0: { display: '1 Example Road, Sampletown', name: '90000001', uprn: '90000001', postcode: PC } }));
        }
        if (id === '609d41ca89251') return new Response(lookupJson({ 0: { root: RB_ROOT } }));
      }
      return new Response('nope', { status: 404 });
    }));
    const addrs = await reigateBansteadAdapter.lookupAddresses(PC);
    expect(addrs).toHaveLength(1);
    const cols = await reigateBansteadAdapter.getCollections(addrs[0]);
    expect(cols).toHaveLength(5);
    expect(seen[0].values.postcode_search.value).toBe(PC);
    expect(seen[1].values.uprnPWB.value).toBe('90000001');
    expect(seen[1].values.minDate.value).toBe('2026-12-18');
    expect(seen[1].values.maxDate.value).toMatch(/^2027-\d{2}-\d{2}$/);
  });

  it('throws when the lookup reports an error', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      if (String(input).includes('isauthenticated')) {
        return new Response(JSON.stringify({ 'auth-session': 'sid123' }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: 'error', error: { message: 'boom' } }), { status: 200 });
    }));
    await expect(reigateBansteadAdapter.lookupAddresses(PC)).rejects.toThrow(/lookup failed/);
  });
});

// ── Elmbridge ───────────────────────────────────────────────────────────────

const ELM_ROWS = {
  0: { Date: '17/12/2026 00:00:00', Service1: 'Domestic Waste Collection Service' },
  1: {
    Date: '24/12/2026 00:00:00',
    Service1: 'Domestic Recycling Collection Service',
    Service2: 'Food Waste Collection Service',
    Service3: 'Textiles and Small WEEE',
  },
  2: { Date: '02/01/2027 00:00:00', Service1: 'Domestic Waste Collection Service', Service2: 'Garden Waste Collection Service' },
};

describe('Elmbridge', () => {
  it('maps address rows and strips a trailing postcode', () => {
    const rows = [{ display: '1 Example Road, Sampletown, ZZ1 1ZZ', name: '000090000001', UPRN: '000090000001', postcode: PC }];
    expect(elmbridgeRowsToAddresses(rows, PC)).toEqual([
      { uprn: '000090000001', display: '1 Example Road, Sampletown', postcode: PC },
    ]);
  });

  it('expands each day into its services, dropping past days', () => {
    const out = elmbridgeRowsToCollections(Object.values(ELM_ROWS), NOW);
    expect(out.map(c => [c.date, c.bin_type, c.notes])).toEqual([
      ['2026-12-24', 'recycling', 'Domestic Recycling'],
      ['2026-12-24', 'food', 'Food Waste'],
      ['2026-12-24', 'other', 'Textiles and Small WEEE'],
      ['2027-01-02', 'general', 'Domestic Waste'],
      ['2027-01-02', 'garden', 'Garden Waste'],
    ]);
  });

  it('runs the form lookups against the right sections', async () => {
    useNow();
    const sections: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/authapi/isauthenticated') {
        return new Response(JSON.stringify({ 'auth-session': 'sid456' }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body));
      sections.push(Object.keys(body.formValues)[0]);
      if (url.searchParams.get('id') === '69d619f23f9fa') {
        expect(body.formValues['Your address'].lu_postcode.value).toBe(PC);
        return new Response(lookupJson({ 0: { display: '1 Example Road, ZZ1 1ZZ', name: '000090000001', UPRN: '000090000001' } }));
      }
      expect(body.formValues['Bin collection information for your address'].UPRN.value).toBe('000090000001');
      return new Response(lookupJson(ELM_ROWS));
    }));
    const addrs = await elmbridgeAdapter.lookupAddresses(PC);
    expect(addrs.map(a => a.display)).toEqual(['1 Example Road']);
    const cols = await elmbridgeAdapter.getCollections(addrs[0]);
    expect(cols).toHaveLength(5);
    expect(sections).toEqual(['Your address', 'Bin collection information for your address']);
  });

  it('returns [] for an empty lookup', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      if (String(input).includes('isauthenticated')) {
        return new Response(JSON.stringify({ 'auth-session': 'sid456' }), { status: 200 });
      }
      return new Response(lookupJson([]));
    }));
    await expect(elmbridgeAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });
});

// ── Tonbridge and Malling ───────────────────────────────────────────────────

const TM_FIELD = 'qabc123_0_0';
const TM_SELECT = 'qabc123_1_0';

function tmPage(inner: string) {
  return `<html><body><form class="site-search"><input name="q" type="search" value=""></form>
<form class="form form--block form--form-builder" method="post" action="/xfp/form/167">
<input type="hidden" name="__token" value="tok&amp;1" />
<input type="hidden" name="page" value="128" />
${inner}
<button type="submit" name="callback" value="{&quot;action&quot;:&quot;find&quot;}" class="btn--lookup">Find</button>
<button type="submit" name="next" value="Next">Next</button>
</form></body></html>`;
}

const TM_START = tmPage(`<input class="form__field" id="${TM_FIELD}" type="text" name="${TM_FIELD}" value="" />`);
const TM_LIST = tmPage(`<input class="form__field" type="text" name="${TM_FIELD}" value="${PC}" />
<select name="${TM_SELECT}">
  <option value="">Select address...</option>
  <option value="900000000001">
    1 Example Road, Sampletown, ZZ1 1ZZ
  </option>
  <option value="900000000002">2 Example Road, Sampletown, ZZ1 1ZZ</option>
</select>`);
const TM_NONE = tmPage(`<input type="text" name="${TM_FIELD}" value="${PC}" />
<select name="${TM_SELECT}"><option value="">Select address...</option><option value="0">No address was found</option></select>`);
const TM_RESULT = tmPage(`<table class="data-table waste-collections-table"><thead><tr><th>Next collection date</th><th>Service</th></tr></thead><tbody>
<tr><td>Wed 16 December</td><td><div class="collections"><p>Brown garden waste</p></div></td></tr>
<tr><td>Thu 24 December</td><td><div class="collections"><p>Food waste</p><p>Green recycling</p></div><div class="bins"><div class="bin"><img src="/g.png" /></div></div></td></tr>
<tr><td><span class="mobile-th">Next collection date<span>:</span> </span>Mon 4 January</td><td><div class="collections"><p>Food waste</p><p>Black domestic waste</p></div></td></tr>
</tbody></table>`);

describe('Tonbridge and Malling', () => {
  it('reads form fields, select options and the callback button', () => {
    const page = parseXfpPage(TM_LIST);
    expect(page.fields).toEqual({ __token: 'tok&1', page: '128', [TM_FIELD]: PC });
    expect(page.textField).toBe(TM_FIELD);
    expect(page.selectField).toBe(TM_SELECT);
    expect(page.callback).toBe('{"action":"find"}');
    expect(optionsToAddresses(page, PC)).toEqual([
      { uprn: '900000000001', display: '1 Example Road, Sampletown', postcode: PC },
      { uprn: '900000000002', display: '2 Example Road, Sampletown', postcode: PC },
    ]);
  });

  it('ignores the "no address found" option', () => {
    expect(optionsToAddresses(parseXfpPage(TM_NONE), PC)).toEqual([]);
  });

  it('parses year-less dates and drops past rows', () => {
    const out = parseCollectionsTable(TM_RESULT, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'food', 'unknown'],
      ['2026-12-24', 'recycling', 'green'],
      ['2027-01-04', 'food', 'unknown'],
      ['2027-01-04', 'general', 'black'],
    ]);
    expect(parseCollectionsTable(tmPage('<p>There are no collections scheduled at this property</p>'), NOW)).toEqual([]);
    expect(() => parseCollectionsTable(tmPage('<p>Oops</p>'), NOW)).toThrow(/unexpected/);
  });

  it('runs the multi-page form with its session cookie', async () => {
    useNow();
    const posts: URLSearchParams[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: string | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'GET') {
        return new Response(TM_START, { status: 200, headers: { 'set-cookie': 'PHPSESSID=s1; path=/' } });
      }
      expect((init?.headers as Record<string, string>).Cookie).toContain('PHPSESSID=s1');
      const body = new URLSearchParams(String(init?.body));
      posts.push(body);
      if (body.has('callback')) return new Response(TM_LIST, { status: 200 });
      return new Response(TM_RESULT, { status: 200 });
    }));
    const addrs = await tonbridgeMallingAdapter.lookupAddresses('zz1 1zz');
    expect(addrs).toHaveLength(2);
    const cols = await tonbridgeMallingAdapter.getCollections(addrs[1]);
    expect(cols).toHaveLength(4);
    const last = posts[posts.length - 1];
    expect(last.get(TM_SELECT)).toBe('900000000002');
    expect(last.get('next')).toBe('Next');
    expect(last.has('callback')).toBe(false);
    expect(posts[0].get(TM_FIELD)).toBe(PC);
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('err', { status: 503 })));
    await expect(tonbridgeMallingAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});
