// Synthetic tests for the Eastbourne/Lewes and Harlow
// adapters. fetch is faked; nothing leaves the process. Postcodes, UPRNs and
// addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildCollections,
  eastbourneAdapter,
  expandCalendar,
  lewesAdapter,
  parseHousePage,
  parseResultsPage,
} from '../adapters/eastbourne-lewes';
import { harlowAdapter, parseCollectionsPage } from '../adapters/harlow';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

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

// ── Eastbourne / Lewes ──────────────────────────────────────────────────────

const RESULTS_PAGE = `<html><h1>Your results</h1><table>
<tr><th>House Prefix</th><th>House Name</th><th>House No</th><th>Address Line 1</th><th>Address Line 2</th><th>Post Code</th><th>Your Collection Details</th></tr>
<tr><td></td><td></td><td>1</td><td>EXAMPLE ROAD</td><td>TESTTOWN</td><td>${PC}</td><td><a class="button" href="house.php?uprn=900000001">Details</a></td></tr>
<tr><td>FLAT 2</td><td>SAMPLE HOUSE</td><td>3</td><td>EXAMPLE ROAD</td><td>TESTTOWN</td><td>${PC}</td><td><a class="button" href="house.php?uprn=900000002">Details</a></td></tr>
<tr><td></td><td></td><td>9</td><td>OTHER ROAD</td><td>TESTTOWN</td><td>ZZ9 9ZZ</td><td><a class="button" href="house.php?uprn=900000009">Details</a></td></tr>
</table></html>`;

const NOT_FOUND_PAGE = `<html><h1>Your results</h1><p>Sorry, we couldn't find your property. <a href="#">Please try searching again</a>.</p></html>`;

const HOUSE_PAGE = `<html><h2>Your collection details</h2><div class="collect">
<p>Your next rubbish collection day is: <strong>Friday 18th December 2026</strong></p>
<p>Your next recycling collection day is: <strong>Tuesday 29th December 2026</strong></p></div>
<a class="button" href="downloads/Test/REF_A.ics">ICS</a>
<a class="button" href="downloads/Test/GW_A.ics">ICS</a></html>`;

const REF_ICS = [
  'BEGIN:VCALENDAR',
  'BEGIN:VTIMEZONE',
  'BEGIN:STANDARD',
  'DTSTART:19701025T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261204',
  'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR;UNTIL=20270115T000000Z',
  'SUMMARY:Refuse and Food Waste Collection',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261211',
  'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR;UNTIL=20270122T000000Z',
  'EXDATE;VALUE=DATE:20261225',
  'SUMMARY:Recycling and Food Waste Collection',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20270108',
  'SUMMARY:Recycling and Food Waste Collection',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const GW_ICS = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261217',
  'RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3',
  'SUMMARY:Garden Waste Collection',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

describe('Eastbourne/Lewes parsing', () => {
  it('reads addresses from the results table and drops other postcodes', () => {
    const out = parseResultsPage(RESULTS_PAGE, PC)!;
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(out[0].display).toBe('1 EXAMPLE ROAD, TESTTOWN');
    expect(out[1].display).toBe('FLAT 2 SAMPLE HOUSE, 3 EXAMPLE ROAD, TESTTOWN');
  });

  it('treats "couldn\'t find your property" as empty and other pages as unexpected', () => {
    expect(parseResultsPage(NOT_FOUND_PAGE, PC)).toEqual([]);
    expect(parseResultsPage('<html>maintenance</html>', PC)).toBeNull();
  });

  it('reads next dates and calendar links from the house page', () => {
    const page = parseHousePage(HOUSE_PAGE, NOW)!;
    expect(page.next).toEqual({ general: '2026-12-18', recycling: '2026-12-29' });
    expect(page.calendars).toEqual([
      'https://environmentfirst.co.uk/downloads/Test/REF_A.ics',
      'https://environmentfirst.co.uk/downloads/Test/GW_A.ics',
    ]);
  });

  it('expands fortnightly rules with UNTIL, COUNT and EXDATE, ignoring timezone rules', () => {
    const ref = expandCalendar(REF_ICS, '2027-03-01');
    expect(ref).toHaveLength(3);
    expect(ref[0].dates).toEqual(['2026-12-04', '2026-12-18', '2027-01-01', '2027-01-15']);
    expect(ref[1].dates).toEqual(['2026-12-11', '2027-01-08', '2027-01-22']);
    expect(ref[2].dates).toEqual(['2027-01-08']);
    expect(expandCalendar(GW_ICS, '2027-03-01')[0].dates).toEqual(['2026-12-17', '2026-12-31', '2027-01-14']);
    expect(expandCalendar(REF_ICS, '2026-12-20')[0].dates).toEqual(['2026-12-04', '2026-12-18']);
  });

  it('keeps the page dates and only adds calendar dates after them', () => {
    const page = parseHousePage(HOUSE_PAGE, NOW)!;
    const out = buildCollections(
      page,
      [expandCalendar(REF_ICS, '2027-03-01'), expandCalendar(GW_ICS, '2027-03-01')],
      NOW,
    );
    const recycling = out.filter(c => c.bin_type === 'recycling').map(c => c.date);
    // Calendar recycling dates on or before the page's 29 Dec are dropped.
    expect(recycling).toEqual(['2026-12-29', '2027-01-08', '2027-01-22']);
    expect(out.filter(c => c.bin_type === 'general').map(c => c.date)).toEqual([
      '2026-12-18', '2027-01-01', '2027-01-15',
    ]);
    expect(out.filter(c => c.bin_type === 'garden').map(c => c.date)).toEqual([
      '2026-12-17', '2026-12-31', '2027-01-14',
    ]);
    expect(out.filter(c => c.bin_type === 'food').map(c => c.date)).toContain('2026-12-18');
    expect(out.every(c => c.date >= '2026-12-17')).toBe(true);
  });
});

describe('eastbourneAdapter / lewesAdapter', () => {
  it('posts the postcode and returns addresses', async () => {
    const fetchMock = stubFetch((url, init) => {
      expect(url).toBe('https://environmentfirst.co.uk/results.php');
      expect(init?.method).toBe('POST');
      expect(new URLSearchParams(String(init?.body)).get('postcode')).toBe(PC);
      return new Response(RESULTS_PAGE, { status: 200 });
    });
    const out = await eastbourneAdapter.lookupAddresses('zz1  1zz');
    expect(out).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns [] for a genuine no-match', async () => {
    stubFetch(() => new Response(NOT_FOUND_PAGE, { status: 200 }));
    await expect(lewesAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(eastbourneAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on a 500 or an unexpected page', async () => {
    stubFetch(() => new Response('oops', { status: 500 }));
    await expect(lewesAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
    stubFetch(() => new Response('<html>maintenance</html>', { status: 200 }));
    await expect(lewesAdapter.lookupAddresses(PC)).rejects.toThrow(/unexpected/);
  });

  it('reads the house page and its calendars', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    stubFetch(url => {
      if (url.includes('house.php?uprn=900000001')) return new Response(HOUSE_PAGE, { status: 200 });
      if (url.endsWith('REF_A.ics')) return new Response(REF_ICS, { status: 200 });
      if (url.endsWith('GW_A.ics')) return new Response('not found', { status: 404 });
      throw new Error(`unexpected ${url}`);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const out = await eastbourneAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out[0]).toMatchObject({ date: '2026-12-18' });
    expect(out.some(c => c.bin_type === 'garden')).toBe(false);
    expect(out.some(c => c.bin_type === 'recycling' && c.date === '2027-01-08')).toBe(true);
    warn.mockRestore();
  });
});

// ── Harlow ──────────────────────────────────────────────────────────────────

const HARLOW_PAGE = `<div class="accounts-summary"><content><div class="summary container-fluid">
<div class="row collectionsrow panel-collapse collapse " id="Account_Bins_Address_collapse"><iframe></iframe></div>
<div class="row collectionsrow">
<div class="col-xs-2 col-sm-2"><img src="x.png" alt="Domestic Refuse Collection"></div>
<div class="col-xs-4 col-sm-4">Non-Recycling</div>
<div class="col-sm-6 col-xs-6">Wed - 16 Dec 2026<br>Wed - 23 Dec 2026<br>
</div>
</div>
<div class="row collectionsrow">
<div class="col-xs-2 col-sm-2"><img src="y.png" alt="Domestic Recycling Collection"></div>
<div class="col-xs-4 col-sm-4">Recycling</div>
<div class="col-sm-6 col-xs-6">Sat - 02 Jan  2027<br>
</div>
</div>
<div class="row collectionsrow">
<div class="col-xs-2 col-sm-2"><img src="z.png" alt="Domestic Food Collection"></div>
<div class="col-xs-4 col-sm-4">Food Caddy</div>
<div class="col-sm-6 col-xs-6">Wed - 23 Dec 2026<br>
</div>
</div>
</div></content></div>`;

describe('Harlow', () => {
  it('parses the collections page, treating Non-Recycling as general', () => {
    const out = parseCollectionsPage(HARLOW_PAGE, NOW)!;
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-23', 'food'],
      ['2026-12-23', 'general'],
      ['2027-01-02', 'recycling'],
    ]);
    expect(parseCollectionsPage('<html>error</html>', NOW)).toBeNull();
  });

  function stubPortal(lookupStatus = 200, rows: unknown = { '0': { uprn: '900000001', display: '1 Example Road', postcode: PC } }) {
    return stubFetch((url, init) => {
      if (url.includes('/authapi/isauthenticated')) {
        return new Response(JSON.stringify({ 'auth-session': 'sid123' }), {
          status: 200,
          headers: { 'set-cookie': 'AWSALB=abc; Path=/' },
        });
      }
      if (url.includes('/apibroker/runLookup')) {
        expect(url).toContain('id=5a6b2c8861aaf');
        const body = JSON.parse(String(init?.body));
        expect(body.formValues['Section 1'].postcode_search.value).toBe(PC);
        if (lookupStatus !== 200) return new Response('Forbidden', { status: lookupStatus });
        return Response.json({ integration: { transformed: { rows_data: rows } } });
      }
      if (url.includes('/custompage/bincollectionsecho')) {
        expect(new URL(url).searchParams.get('uprn')).toBe('900000001');
        return new Response(HARLOW_PAGE, { status: 200 });
      }
      throw new Error(`unexpected ${url}`);
    });
  }

  it('looks up addresses through the apibroker and reads the page', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    stubPortal();
    const addresses = await harlowAdapter.lookupAddresses(PC);
    expect(addresses).toEqual([{ uprn: '900000001', display: '1 Example Road', postcode: PC }]);
    const out = await harlowAdapter.getCollections(addresses[0]);
    expect(out).toHaveLength(3);
  });

  it('returns [] for no rows and rejects a 403 on the address lookup', async () => {
    stubPortal(200, []);
    await expect(harlowAdapter.lookupAddresses(PC)).resolves.toEqual([]);
    stubPortal(403);
    await expect(harlowAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

it('distinguishes property results from calendar dates and requires food evidence',()=>{
  const page={next:{general:'2026-12-18'},calendars:[]};
  expect(buildCollections(page,[],NOW).map(c=>[c.bin_type,c.dateSource])).toEqual([['general','council']]);
  const events=[{summary:'Refuse and Food Waste',dates:['2026-12-18','2027-01-02']}];
  expect(buildCollections(page,[events],NOW).map(c=>c.dateSource)).toEqual(['calendar','council','calendar','calendar']);
  expect(expandCalendar('BEGIN:VEVENT\nDTSTART:20270101\nSUMMARY:Refuse\nEND:VEVENT','2026-12-31')).toEqual([]);
});
