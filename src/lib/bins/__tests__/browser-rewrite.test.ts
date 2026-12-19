// Synthetic tests for the plain-HTTP public dashboard (High Peak, Staffordshire
// Moorlands) and Babergh / Mid Suffolk adapters. fetch is faked; nothing leaves
// the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LookupBlockedError } from '../parsing';
import {
  highPeakAdapter,
  moorlandsAdapter,
  peakEventDates,
  peakEvents,
  peakPremises,
} from '../adapters/peak-dashboard';
import {
  baberghAdapter,
  midSuffolkAdapter,
  suffolkAddresses,
  suffolkDates,
  suffolkForm,
  suffolkTable,
} from '../adapters/suffolk-joint';

const PC = 'ZZ1 1ZZ';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-17T09:00:00Z'));
}

type Reply = { status?: number; body?: string; headers?: Record<string, string> };
function stubFetch(route: (url: string, init: RequestInit) => Reply) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const r = route(String(url), init);
    return new Response(r.body ?? '', { status: r.status ?? 200, headers: r.headers });
  }));
  return calls;
}

// ── Public dashboard ─────────────────────────────────────────────────────────

const TOKEN = '<input name="__RequestVerificationToken" type="hidden" value="tok-123" />';
const DASH_START = `<form id="frmSelPrem" method="post">${TOKEN}</form>`;
const premises = (rows: unknown[]) =>
  `${DASH_START}<script>new ejs.dropdowns.DropDownList({
  "dataSource": ejs.data.DataUtil.parse.isJson(${JSON.stringify(rows, null, 2)}),
  "debounceDelay": 300.0,
  "fields": {"text": "Premises","value": "UPRN"}
}).appendTo("#Premises");
new ejs.schedule.Schedule({
  "eventSettings": {"dataSource": ejs.data.DataUtil.parse.isJson([]),
    "minimumEventDuration": 1.0}
});</script>`;
const schedule = (events: unknown[]) =>
  `${DASH_START}<script>new ejs.dropdowns.DropDownList({
  "dataSource": ejs.data.DataUtil.parse.isJson([]),
  "debounceDelay": 300.0
}).appendTo("#Premises");
new ejs.schedule.Schedule({
  "agendaDaysCount": 31.0,
  "eventSettings": {
    "dataSource": ejs.data.DataUtil.parse.isJson(${JSON.stringify(events, null, 2)}),
    "minimumEventDuration": 1.0
  }
});</script>`;

const PREMISES = [
  { id: 1, UPRN: 99990001.0, Premises: '1 Example Road, Testtown, ZZ1 1ZZ' },
  { id: 2, UPRN: 99990002.0, Premises: '2 Example Road, Testtown, ZZ1 1ZZ' },
];
const EVENTS = [
  { Subject: 'Rubbish', StartTime: '2026-12-10T00:00:00', Status: 'Closed-Complete' },
  { Subject: 'Recycling', StartTime: '2026-12-23T00:00:00', Status: 'Not Started' },
  { Subject: 'Food', StartTime: '2026-12-23T00:00:00', Status: 'Not Started' },
  { Subject: 'Food', StartTime: '2026-12-23T00:00:00', Status: 'Not Started' },
  { Subject: 'Garden', StartTime: '2027-01-06T00:00:00', Status: 'Cancelled' },
  { Subject: 'Rubbish', StartTime: '2026-12-30T00:00:00', Status: 'Not Started' },
  { Subject: 'Street sweeping', StartTime: '2026-12-31T00:00:00', Status: 'Not Started' },
];

describe('public dashboard parsing', () => {
  it('reads premises with whole-number UPRNs', () => {
    expect(peakPremises(premises(PREMISES), PC)).toEqual([
      { uprn: '99990001', display: '1 Example Road, Testtown, ZZ1 1ZZ', postcode: PC },
      { uprn: '99990002', display: '2 Example Road, Testtown, ZZ1 1ZZ', postcode: PC },
    ]);
  });

  it('keeps future known collections once and skips past, cancelled and unknown events', () => {
    const rows = peakEventDates(peakEvents(schedule(EVENTS)), new Date('2026-12-17T09:00:00Z'));
    expect(rows.map(r => [r.date, r.bin_type])).toEqual([
      ['2026-12-23', 'recycling'], ['2026-12-23', 'food'], ['2026-12-30', 'general'],
    ]);
  });

  it('returns nothing for a page without the widgets', () => {
    expect(peakPremises('<html></html>', PC)).toEqual([]);
    expect(peakEvents('<html></html>')).toEqual([]);
  });
});

describe('public dashboard adapter', () => {
  it('rejects a changed label before selecting the premises',async()=>{
    const calls=stubFetch(()=>({body:premises(PREMISES)}));
    const choice={postcode:PC,uprn:'99990001',display:'Changed label'};
    await expect(highPeakAdapter.lookupOffered!(choice)).resolves.toBeNull();
    expect(calls.some(c=>c.url.endsWith('handler=SelectPrem'))).toBe(false);
    expect(calls.filter(c=>c.url.endsWith('handler=SearchPostcode'))).toHaveLength(1);
  });

  it('searches the postcode, selects the premises and reads the calendar', async () => {
    freezeTime();
    const calls = stubFetch((url, init) => {
      if (url.endsWith('handler=SearchPostcode')) {
        return { status: 302, headers: { location: '/PublicDashboard', 'set-cookie': 'sess=b; path=/' } };
      }
      if (url.endsWith('handler=SelectPrem')) return { body: schedule(EVENTS) };
      if (init.headers && JSON.stringify(init.headers).includes('sess=b')) return { body: premises(PREMISES) };
      return { body: DASH_START, headers: { 'set-cookie': 'sess=a; path=/' } };
    });
    const addresses = await highPeakAdapter.lookupAddresses(PC);
    expect(addresses.map(a => a.uprn)).toEqual(['99990001', '99990002']);
    expect(calls[0].url).toBe('https://bins.highpeak.gov.uk/PublicDashboard');
    const search = calls.find(c => c.url.endsWith('handler=SearchPostcode'))!;
    expect(String(search.init.body)).toContain('__RequestVerificationToken=tok-123');

    const cols = await highPeakAdapter.getCollections(addresses[1]);
    expect(cols.map(c => c.bin_type)).toEqual(['recycling', 'food', 'general']);
    const select = calls.find(c => c.url.endsWith('handler=SelectPrem'))!;
    expect(String(select.init.body)).toContain('SelectedPremises=99990002');
  });

  it('returns no addresses when the postcode has none', async () => {
    stubFetch(() => ({ body: premises([]) }));
    await expect(moorlandsAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('returns null for an address that is no longer offered', async () => {
    stubFetch(() => ({ body: premises(PREMISES) }));
    await expect(moorlandsAdapter.lookupSelection!(PC, '12345678')).resolves.toBeNull();
  });

  it('rejects with LookupBlockedError on a 403', async () => {
    stubFetch(() => ({ status: 403, body: 'Forbidden' }));
    await expect(highPeakAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Babergh / Mid Suffolk ────────────────────────────────────────────────────

const NS = '_com_placecube_digitalplace_local_waste_portlet_CollectionDayFinderPortlet_';
const SUFFOLK_PAGE = `<script>
  Liferay.ThemeDisplay = { getCompanyId: function() {
				return '424242';
			} };
  Liferay.authToken = 'abcDEF12';
</script>
<form action="https://babergh.gov.uk/check-your-collection-day?p_p_id=x&amp;p_p_lifecycle=0&amp;_x_mvcRenderCommandName=%2Fcollection_day_finder%2Fget_days" method="post">
<input id="${NS}formDate" name="${NS}formDate" type="hidden" value="1700000000000" />
</form>`;
const SUFFOLK_ADDRESSES = [
  { UPRN: '99990011', fullAddress: '11 Sample Lane, Testville, ZZ1 1ZZ' },
  { UPRN: '99990012', fullAddress: '12 Sample Lane, Testville, ZZ1 1ZZ' },
  { UPRN: '', fullAddress: 'No id' },
];
const SUFFOLK_RESULT = `<table class="table"><thead><tr><th>Collection type</th><th>Next collection</th><th>Frequency</th></tr></thead>
<tbody>
<tr><td>Food Waste Collection</td><td> Friday 18 Dec 2026 </td><td>Friday</td></tr>
<tr><td>Garden Waste Collection (Brown Bin)</td><td> Thursday 24 Dec 2026 </td><td>Thursday fortnightly</td></tr>
<tr><td>Refuse Collection (General Rubbish)</td><td> Tuesday 29 Dec 2026 </td><td>Friday Week1</td></tr>
<tr><td>Trade Refuse Collection</td><td> Tuesday 29 Dec 2026 </td><td>Friday</td></tr>
<tr><td>Recycling Collection</td><td> Monday 14 Dec 2026 </td><td>Friday Week2</td></tr>
</tbody></table>`;

describe('Suffolk parsing', () => {
  it('reads the auth token, company id and form action from the page', () => {
    expect(suffolkForm(SUFFOLK_PAGE)).toEqual({
      authToken: 'abcDEF12',
      companyId: '424242',
      action: 'https://babergh.gov.uk/check-your-collection-day?p_p_id=x&p_p_lifecycle=0&_x_mvcRenderCommandName=%2Fcollection_day_finder%2Fget_days',
      formDate: '1700000000000',
    });
    expect(suffolkForm('<html></html>')).toBeNull();
  });

  it('keeps addresses with a UPRN', () => {
    expect(suffolkAddresses(SUFFOLK_ADDRESSES, PC).map(a => a.uprn)).toEqual(['99990011', '99990012']);
    expect(suffolkAddresses({ exception: 'x' }, PC)).toEqual([]);
  });

  it('reads the result table, keeping household services from today on', () => {
    const rows = suffolkDates(suffolkTable(SUFFOLK_RESULT), new Date('2026-12-17T09:00:00Z'));
    expect(rows.map(r => [r.date, r.bin_type])).toEqual([
      ['2026-12-18', 'food'], ['2026-12-24', 'garden'], ['2026-12-29', 'general'],
    ]);
  });
});

describe('Suffolk adapter', () => {
  it('looks up addresses through the JSON web service and posts the chosen UPRN', async () => {
    freezeTime();
    const calls = stubFetch(url => {
      if (url.endsWith('/api/jsonws/invoke')) return { body: JSON.stringify(SUFFOLK_ADDRESSES) };
      if (url.includes('get_days')) return { body: SUFFOLK_RESULT };
      return { body: SUFFOLK_PAGE, headers: { 'set-cookie': 'JSESSIONID=s1; path=/' } };
    });
    const addresses = await baberghAdapter.lookupAddresses(PC);
    expect(addresses).toHaveLength(2);
    const invoke = calls.find(c => c.url.endsWith('/api/jsonws/invoke'))!;
    const sent = new URLSearchParams(String(invoke.init.body));
    expect(sent.get('p_auth')).toBe('abcDEF12');
    expect(JSON.parse(sent.get('cmd')!)).toEqual({
      '/placecube_digitalplace.addresscontext/search-address-by-postcode': {
        companyId: '424242', postcode: PC, fallbackToNationalLookup: false,
      },
    });

    const cols = await baberghAdapter.getCollections(addresses[0]);
    expect(cols.map(c => c.bin_type)).toEqual(['food', 'garden', 'general']);
    const form = calls.find(c => c.url.includes('get_days'))!;
    expect(new URLSearchParams(String(form.init.body)).get(NS + 'uprn')).toBe('99990011');
  });

  it('returns no addresses for an empty result', async () => {
    stubFetch(url => (url.endsWith('/api/jsonws/invoke') ? { body: '[]' } : { body: SUFFOLK_PAGE }));
    await expect(midSuffolkAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('returns no collections when the table is empty', async () => {
    stubFetch(url => {
      if (url.endsWith('/api/jsonws/invoke')) return { body: JSON.stringify(SUFFOLK_ADDRESSES) };
      if (url.includes('get_days')) return { body: '<p>No collections</p>' };
      return { body: SUFFOLK_PAGE };
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(midSuffolkAdapter.getCollections({ uprn: '99990012', display: 'x', postcode: PC })).resolves.toEqual([]);
  });

  it('rejects with LookupBlockedError when the address lookup gets a 403', async () => {
    stubFetch(url => (url.endsWith('/api/jsonws/invoke') ? { status: 403, body: 'Forbidden' } : { body: SUFFOLK_PAGE }));
    await expect(midSuffolkAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
