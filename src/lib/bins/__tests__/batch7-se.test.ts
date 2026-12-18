// Synthetic tests for the Ashford, Sevenoaks and Tunbridge Wells adapters.
// fetch is faked; nothing leaves the process. Postcode, ids and addresses
// are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ashfordAdapter,
  parseAshfordAddresses,
  parseAshfordCollections,
} from '../adapters/ashford';
import {
  parseSevenoaksAddresses,
  parseSevenoaksCollections,
  sevenoaksAdapter,
} from '../adapters/sevenoaks';
import {
  parseTunbridgeWellsAddresses,
  parseTunbridgeWellsCollections,
  tunbridgeWellsAdapter,
} from '../adapters/tunbridge-wells';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── Ashford ──────────────────────────────────────────────────────────────────

const ASH_STATE =
  '<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="vs&amp;1" />' +
  '<input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="ev1" />';
const ASH_START = `<form method="post" action="./" id="form1">${ASH_STATE}<input name="ctl00$ContentPlaceHolder1$CollectionDayLookup2$TextBox_PostCode" type="text" /></form>`;
const ASH_LIST =
  `<form>${ASH_STATE}<select name="ctl00$ContentPlaceHolder1$CollectionDayLookup2$DropDownList_Addresses" id="ContentPlaceHolder1_CollectionDayLookup2_DropDownList_Addresses">` +
  '<option value="0">Select address...</option>' +
  '<option value="900000001">1 EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ</option>' +
  '<option value="900000002">2 EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ</option>' +
  '</select></form>';
const ASH_NONE =
  `<form>${ASH_STATE}<select name="x$DropDownList_Addresses" id="ContentPlaceHolder1_CollectionDayLookup2_DropDownList_Addresses">` +
  '<option value="0">Select address...</option><option value="99999">No addresses found</option></select>' +
  '<span class="error_message">No addresses could be found for the postcode entered.</span></form>';
const ASH_RESULT =
  `<form>${ASH_STATE}<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_FullAddress">1 EXAMPLE ROAD</span>` +
  '<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_HouseholdWaste_Day">Tuesday</span>.<br />It is a <b>fortnightly</b> collection, and your next collection date is ' +
  '<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_HouseholdWaste_Date">Tuesday 22/12/2026</span>' +
  '<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_RecyclingWaste_Day">Thursday</span>.<br />It is a <b>fortnightly</b> collection, and your next collection date is ' +
  '<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_RecyclingWaste_Date">Thursday 31/12/2026</span>' +
  '<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_FoodWaste_Day">Tuesday</span>.<br />It is a <b>weekly</b> collection, and your next collection date is ' +
  '<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_FoodWaste_Date">Tuesday 15/12/2026</span>' +
  '<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_GardenWaste_Day">Tuesday</span>.<br />It is a <b>fortnightly</b> collection. Your next collection date is ' +
  '<span id="ContentPlaceHolder1_CollectionDayLookup2_Label_GardenWaste_Date">Tuesday 12/01/2027</span></form>';

describe('Ashford parsing', () => {
  it('reads UPRN options and skips placeholders', () => {
    const out = parseAshfordAddresses(ASH_LIST, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(out[0].display).toBe('1 EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ');
  });

  it('returns [] for a genuine no-addresses answer', () => {
    expect(parseAshfordAddresses(ASH_NONE, PC)).toEqual([]);
  });

  it('throws on an unexpected page', () => {
    expect(() => parseAshfordAddresses('<html>maintenance</html>', PC)).toThrow();
  });

  it('keeps future stream dates with frequency', () => {
    const out = parseAshfordCollections(ASH_RESULT, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.frequency])).toEqual([
      ['2026-12-22', 'general', 'fortnightly'],
      ['2026-12-31', 'recycling', 'fortnightly'],
      ['2027-01-12', 'garden', 'fortnightly'],
    ]);
  });
});

describe('ashfordAdapter', () => {
  it('runs the search and select posts', async () => {
    const posts: URLSearchParams[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') {
        return new Response(ASH_START, { status: 200, headers: { 'set-cookie': 'ASP.NET_SessionId=abc; path=/' } });
      }
      const body = new URLSearchParams(String(init.body));
      posts.push(body);
      expect(body.get('__VIEWSTATE')).toBe('vs&1');
      if (body.has('ctl00$ContentPlaceHolder1$CollectionDayLookup2$Button_SelectAddress')) {
        return new Response(ASH_RESULT, { status: 200 });
      }
      return new Response(ASH_LIST, { status: 200 });
    }));
    const addresses = await ashfordAdapter.lookupAddresses('zz1  1zz');
    expect(addresses).toHaveLength(2);
    expect(posts[0].get('ctl00$ContentPlaceHolder1$CollectionDayLookup2$TextBox_PostCode')).toBe(PC);
    const out = await ashfordAdapter.getCollections(addresses[0]);
    expect(out.length).toBeGreaterThan(0);
    expect(posts.at(-1)!.get('ctl00$ContentPlaceHolder1$CollectionDayLookup2$DropDownList_Addresses')).toBe('900000001');
  });

  it('rejects when the address lookup gets a 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
    await expect(ashfordAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Sevenoaks ────────────────────────────────────────────────────────────────

const SEV_PAGE = "<script>var CSRF = 'abc123';var AJAX_URL = '/w/ajax?webpage_subpage_id=PAG0001509GBDJR1&webpage_token=fff000';</script>";
const SEV_SEARCH = {
  result: 'success',
  response: {
    text: 2,
    options: [
      { id: '4001', summary_address: '1 Example Road, Testtown, ZZ1 1ZZ' },
      { id: 4002, summary_address: '2 Example Road, Testtown, ZZ1 1ZZ' },
    ],
  },
};
const SEV_RESULT_HTML =
  '<div><span>Refuse Day</span> Thursday <span>Address</span> 1 Example Road</div>' +
  '<table><tr><td>Thu, 24 Dec 2026 00:00 am</td></tr></table>' +
  '<div><h3>Recycling</h3></div><div>Your next collection date is</div><div>NextCollectionDate <span>Monday, 04 January 2027</span></div>' +
  '<div><h3>General waste</h3></div><div>Your next collection date is</div><div>NextCollectionDate <span>Thursday, 24 December 2026</span></div>' +
  '<div><h3>Food</h3></div><div>Your next collection date is</div><div>NextCollectionDate <span>Thursday, 17 December 2026</span></div>' +
  '<div><h3>Garden waste</h3></div><div>Your next collection date is</div><div>NextCollectionDate <span>Thursday, 21 January 2027</span></div>' +
  '<div>Report a missed collection</div>';

describe('Sevenoaks parsing', () => {
  it('reads property ids and skips the count row', () => {
    const withCount = { ...SEV_SEARCH, response: { ...SEV_SEARCH.response, options: [{ id: '', summary_address: '2 addresses found' }, ...SEV_SEARCH.response.options] } };
    expect(parseSevenoaksAddresses(withCount, PC).map(a => a.uprn)).toEqual(['4001', '4002']);
  });

  it('returns [] when no addresses are found', () => {
    const none = { result: 'success', response: { text: 0, options: [{ id: '', summary_address: 'No addresses found' }] } };
    expect(parseSevenoaksAddresses(none, PC)).toEqual([]);
  });

  it('maps headings to streams and drops past dates', () => {
    const out = parseSevenoaksCollections(SEV_RESULT_HTML, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-24', 'general'],
      ['2027-01-04', 'recycling'],
      ['2027-01-21', 'garden'],
    ]);
  });

  it('throws on an unexpected results page', () => {
    expect(() => parseSevenoaksCollections('<html>oops</html>', NOW)).toThrow();
  });
});

describe('sevenoaksAdapter', () => {
  it('searches, selects and reads the results page', async () => {
    const actions: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === 'POST') {
        const body = new URLSearchParams(String(init.body));
        expect(body.get('form_check_ajax')).toBe('abc123');
        expect(u).toContain('widget_action=handle_event');
        const action = body.get('code_action')!;
        actions.push(action);
        if (action === 'search') {
          expect(JSON.parse(body.get('code_params')!)).toEqual({ search_item: PC });
          return Response.json(SEV_SEARCH);
        }
        return Response.json({ result: 'success', response: { url: 'https://sevenoaks-dc-host01.oncreate.app/w/webpage/results?id=4001' } });
      }
      if (u.includes('/w/webpage/results')) return Response.json({ data: SEV_RESULT_HTML });
      return new Response(SEV_PAGE, { status: 200, headers: { 'set-cookie': 'sess=1; path=/' } });
    }));
    const addresses = await sevenoaksAdapter.lookupAddresses(PC);
    expect(addresses).toHaveLength(2);
    const out = await sevenoaksAdapter.getCollections(addresses[0]);
    expect(actions).toEqual(['search', 'address_selected']);
    expect(out.length).toBeGreaterThan(0);
  });

  it('refuses a results link on another host', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return Response.json({ result: 'success', response: { url: 'https://elsewhere.example/x' } });
      return new Response(SEV_PAGE, { status: 200 });
    }));
    await expect(sevenoaksAdapter.getCollections({ uprn: '4001', display: 'x', postcode: PC })).rejects.toThrow();
  });

  it('rejects when the address lookup gets a 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
    await expect(sevenoaksAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Tunbridge Wells ──────────────────────────────────────────────────────────

const TW_ADDRESSES = {
  integration: {
    transformed: {
      rows_data: {
        '900000011': { display: '1 Example Road, Testtown, ZZ1 1ZZ', uprn: '900000011', postcode: PC },
        '900000012': { display: '2 Example Road, Testtown, ZZ1 1ZZ', uprn: '900000012', postcode: PC },
      },
    },
  },
};
const TW_COLLECTIONS = {
  integration: {
    transformed: {
      rows_data: {
        0: { collectionType: 'Refuse', nextDate: 'Tuesday 22 December', nextDateUnformatted: '22/12/2026' },
        1: { collectionType: 'Recycling', nextDate: 'Thursday 31 December', nextDateUnformatted: '31/12/2026' },
        2: { collectionType: 'Food', nextDate: 'Tuesday 15 December', nextDateUnformatted: '15/12/2026' },
        3: { collectionType: 'Garden', nextDate: 'Thursday 7 January', nextDateUnformatted: '07/01/2027' },
      },
    },
  },
};

describe('Tunbridge Wells parsing', () => {
  it('reads addresses', () => {
    const out = parseTunbridgeWellsAddresses(TW_ADDRESSES, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000011', '900000012']);
  });

  it('returns [] when there are no rows', () => {
    expect(parseTunbridgeWellsAddresses({ integration: { transformed: { rows_data: [] } } }, PC)).toEqual([]);
  });

  it('keeps future collections', () => {
    const out = parseTunbridgeWellsCollections(TW_COLLECTIONS, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'general'],
      ['2026-12-31', 'recycling'],
      ['2027-01-07', 'garden'],
    ]);
  });
});

describe('tunbridgeWellsAdapter', () => {
  it('opens a session and runs both lookups', async () => {
    const calls: Array<{ id: string | null; body: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(String(url));
      if (u.pathname === '/authapi/isauthenticated') {
        return Response.json({ 'auth-session': 'sid1' }, { headers: { 'set-cookie': 'PHPSESSID=x; path=/' } });
      }
      expect(u.searchParams.get('sid')).toBe('sid1');
      const body = JSON.parse(String(init?.body));
      calls.push({ id: u.searchParams.get('id'), body });
      return Response.json(u.searchParams.get('id') === '11c66af5fbe94' ? TW_ADDRESSES : TW_COLLECTIONS);
    }));
    const addresses = await tunbridgeWellsAdapter.lookupAddresses(PC);
    expect(addresses).toHaveLength(2);
    await tunbridgeWellsAdapter.getCollections(addresses[0]);
    expect(calls[0].body).toEqual({ formValues: { Property: { postcode_search: { value: PC } } } });
    expect(calls[1].body).toEqual({ formValues: { Property: { siteReference: { value: '900000011' } } } });
  });

  it('rejects when the address lookup gets a 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
    await expect(tunbridgeWellsAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on an unexpected lookup response', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('isauthenticated')) return Response.json({ 'auth-session': 'sid1' });
      return Response.json({ result: 'logout' });
    }));
    await expect(tunbridgeWellsAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});
