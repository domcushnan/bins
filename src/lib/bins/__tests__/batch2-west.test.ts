// Synthetic tests for the Cheshire East, Cheshire West and Chester,
// Telford & Wrekin and Herefordshire adapters. fetch is faked; nothing leaves
// the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cheshireEastAdapter,
  parseCheshireEastAddresses,
  parseCheshireEastJobs,
} from '../adapters/cheshire-east';
import { cheshireWestAdapter, cwacJobsToCollections } from '../adapters/cheshire-west';
import { decodeTelford, telfordBinsToCollections, telfordWrekinAdapter } from '../adapters/telford-wrekin';
import { herefordshireAdapter, parseHerefordshirePage } from '../adapters/herefordshire';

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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

// ── Cheshire East ────────────────────────────────────────────────────────────

const CE_SEARCH = `
<div class="outer-results-panel"><fieldset>
  <a class="select-csv-address" data-url="/x" data-uprn="900000001" tabindex="11" >1 Example Road, ZZ1 1ZZ</a><br />
  <a class="select-csv-address" data-url="/x" data-uprn="900000002" tabindex="12" >Flat 2 &amp; 3, Example Road</a>
</fieldset></div>`;

function ceRow(day: string, date: string, job: string): string {
  return `<tr class="data-row recyclable-bin-type" title="Waste-1">
    <td class="graphic-cell"></td><td class="visible-cell">
    <label for="${day}">${day}</label> &nbsp; <label for="">${date}</label> &nbsp;
    <label for="${job.replace(/ /g, '_')}">${job}</label></td></tr>`;
}

const CE_JOBS = `<div class="outer-results-panel"><table class="job-details">
  ${ceRow('Tuesday', '15/12/2026', 'Empty Standard General Waste')}
  ${ceRow('Tuesday', '22/12/2026', 'Empty Standard Mixed Recycling')}
  ${ceRow('Tuesday', '22/12/2026', 'Empty Bin 23L Kerbside Caddy')}
  ${ceRow('Tuesday', '29/12/2026', 'Empty Standard General Waste')}
  ${ceRow('Tuesday', '05/01/2027', 'Empty Standard Garden Waste')}
</table></div>`;

describe('Cheshire East', () => {
  it('parses address links', () => {
    const out = parseCheshireEastAddresses(CE_SEARCH, PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000002', display: 'Flat 2 & 3, Example Road', postcode: PC },
    ]);
  });

  it('keeps upcoming jobs and maps bin types', () => {
    const out = parseCheshireEastJobs(CE_JOBS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'recycling', 'silver'],
      ['2026-12-22', 'food', 'unknown'],
      ['2026-12-29', 'general', 'black'],
      ['2027-01-05', 'garden', 'green'],
    ]);
  });

  it('runs the search then the job list', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/Search?')) return new Response(CE_SEARCH);
      if (url.includes('/GetBartecJobList?')) return new Response(CE_JOBS);
      return new Response('nope', { status: 404 });
    }));
    const addresses = await cheshireEastAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    expect(new URL(calls[0]).searchParams.get('postcode')).toBe(PC);
    const out = await cheshireEastAdapter.getCollections(addresses[1]);
    expect(out).toHaveLength(4);
    expect(new URL(calls[1]).searchParams.get('uprn')).toBe('900000002');
  });

  it('throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(cheshireEastAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});

// ── Cheshire West and Chester ────────────────────────────────────────────────

const CW_JOBS = [
  { serviceType: 'Empty 180L Domestic', collectionDateTime: '2026-12-10T07:00:00' },
  { serviceType: 'Empty 180L Blue', collectionDateTime: '2026-12-18T07:00:00' },
  { serviceType: 'Empty 180L Red', collectionDateTime: '2026-12-18T07:00:00' },
  { serviceType: 'Empty 23L Caddy', collectionDateTime: '2026-12-18T07:00:00' },
  { serviceType: 'Empty 23L Caddy', collectionDateTime: '2026-12-18T07:00:00' },
  { serviceType: 'Empty 180L Domestic', collectionDateTime: '2026-12-24T07:00:00' },
  { serviceType: 'Empty 240L Garden', collectionDateTime: '2027-01-07T07:00:00' },
];

function lookupBody(rows: unknown) {
  return { integration: { transformed: { error: null, rows_data: rows } } };
}

describe('Cheshire West and Chester', () => {
  it('keeps blue and red lidded bins apart and drops past jobs', () => {
    const out = cwacJobsToCollections(CW_JOBS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'food', 'brown'],
      ['2026-12-18', 'recycling', 'blue'],
      ['2026-12-18', 'recycling', 'red'],
      ['2026-12-24', 'general', 'black'],
      ['2027-01-07', 'garden', 'green'],
    ]);
  });

  function stubForm(scheduleRows: unknown[][]) {
    const bodies: Array<{ id: string; body: { formValues: Record<string, Record<string, { value: unknown }>> }; sid: string | null }> = [];
    let scheduleCall = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/authapi/isauthenticated') {
        return new Response(JSON.stringify({ 'auth-session': 'sid123' }), {
          headers: { 'set-cookie': 'AWSALB=abc; path=/' },
        });
      }
      const id = url.searchParams.get('id') ?? '';
      bodies.push({ id, body: JSON.parse(String(init?.body)), sid: url.searchParams.get('sid') });
      if (id === '580f214c7f5b5') {
        return json(lookupBody({
          '900000001': { display: '1 Example Road, Testtown', uprn: '900000001', postcode: PC },
          '900000002': { display: '2 Example Road, Testtown', uprn: '900000002', postcode: PC },
        }));
      }
      if (id === '609b918c7dd6d') return json(lookupBody({ 0: { AuthenticateResponse: 'tok' } }));
      if (id === '6101d23110243') return json(lookupBody(scheduleRows[Math.min(scheduleCall++, scheduleRows.length - 1)]));
      return new Response('nope', { status: 404 });
    }));
    return bodies;
  }

  it('looks up addresses with the session id', async () => {
    const bodies = stubForm([[]]);
    const out = await cheshireWestAdapter.lookupAddresses(PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
    expect(bodies[0].sid).toBe('sid123');
    expect(bodies[0].body.formValues['Whats your collection day?'].postcode_search.value).toBe(PC);
  });

  it('fetches a token then the schedule, retrying once on an empty answer', async () => {
    const bodies = stubForm([[], CW_JOBS]);
    const out = await cheshireWestAdapter.getCollections({ uprn: '900000002', display: 'x', postcode: PC });
    expect(out).toHaveLength(5);
    const schedule = bodies.filter(b => b.id === '6101d23110243');
    expect(schedule).toHaveLength(2);
    const fields = schedule[1].body.formValues['Whats your collection day?'];
    expect(fields.UPRN.value).toBe('900000002');
    expect(fields.AuthenticateResponse.value).toBe('tok');
  });

  it('throws when the auth call fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 500 })));
    await expect(cheshireWestAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });
});

// ── Telford & Wrekin ─────────────────────────────────────────────────────────

const TF_BINS = [
  { name: 'Purple / Blue Containers', description: 'Friday every other week', nextDate: 'Thursday 24th December' },
  { name: 'Silver Containers', description: 'Friday every week', nextDate: 'Friday 18th December' },
  { name: 'Green Container', description: 'Friday every other week', nextDate: 'Friday 1st January' },
  { name: 'Red Top Container', description: 'Friday every other week', nextDate: 'Friday 11th December' },
];

describe('Telford & Wrekin', () => {
  it('decodes the double-encoded JSON', () => {
    expect(decodeTelford(JSON.stringify(JSON.stringify({ success: true, properties: [] })))).toEqual({
      success: true,
      properties: [],
    });
  });

  it('maps containers and places year-less dates', () => {
    const out = telfordBinsToCollections(TF_BINS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-18', 'food', 'silver', 'weekly'],
      ['2026-12-24', 'recycling', 'purple', 'fortnightly'],
      ['2027-01-01', 'garden', 'green', 'fortnightly'],
    ]);
  });

  it('runs postcode then property search', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/PostcodeSearch')) {
        return new Response(JSON.stringify(JSON.stringify({
          success: true,
          properties: [{ UPRN: '900000001', Description: '1 Example Road, Testtown', PostCode: PC }],
        })));
      }
      if (url.pathname.endsWith('/PropertySearch')) {
        expect(url.searchParams.get('uprn')).toBe('900000001');
        return new Response(JSON.stringify(JSON.stringify({ success: true, bincollections: TF_BINS })));
      }
      return new Response('nope', { status: 404 });
    }));
    const addresses = await telfordWrekinAdapter.lookupAddresses(PC);
    expect(addresses).toEqual([{ uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC }]);
    expect(await telfordWrekinAdapter.getCollections(addresses[0])).toHaveLength(3);
  });

  it('returns no addresses for an out-of-area postcode but throws on other failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(JSON.stringify({
      success: false, errormessage: 'Invalid postcode area', properties: [],
    })))));
    await expect(telfordWrekinAdapter.lookupAddresses(PC)).resolves.toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(JSON.stringify({
      success: false, errormessage: 'Something broke', bincollections: [],
    })))));
    await expect(telfordWrekinAdapter.getCollections({ uprn: '1', display: 'x', postcode: PC })).rejects.toThrow();
  });
});

// ── Herefordshire ────────────────────────────────────────────────────────────

const HF_PAGE = `<html><body>
<div id="binCollectionDetails" class="bin-collection-block">
  <h2>Your next collection days</h2>
  <h3 class="c-supplement__heading">General rubbish - black sacks</h3>
  <ul><li>Monday 14 December 2026 (last collection)</li><li>Monday 21 December 2026 (next collection)</li>
      <li>Monday 4 January 2027 (subsequent collection)</li></ul>
  <h3 class="c-supplement__heading">Recycling - green bin</h3>
  <ul><li>Monday 28 December 2026 (next collection)</li></ul>
  <h3 class="c-supplement__heading">Garden waste - brown bin</h3>
  <p>Subscribe to our garden waste service.</p>
  <h3 class="c-supplement__heading">Calendar</h3>
  <ul><li><a href="/cal.pdf">Download your calendar</a></li></ul>
</div>
<script src="/js/components/binCollection.js"></script>
<aside><h3>Elsewhere</h3><ul><li>Monday 1 February 2027</li></ul></aside>
</body></html>`;

describe('Herefordshire', () => {
  it('reads dated lists under each heading, with the named colour', () => {
    const out = parseHerefordshirePage(HF_PAGE, NOW);
    expect(out?.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-21', 'general', 'black'],
      ['2026-12-28', 'recycling', 'green'],
      ['2027-01-04', 'general', 'black'],
    ]);
  });

  it('returns null when the page has no schedule block', () => {
    expect(parseHerefordshirePage('<html>maintenance</html>', NOW)).toBeNull();
  });

  it('looks up addresses then loads the schedule page', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/GetAddresses')) {
        expect(url.searchParams.get('postcode')).toBe(PC);
        return json([{ blpu_uprn: '900000001', postal_address_string: '1 Example Road, Testtown, ZZ1 1ZZ', postcode: PC }]);
      }
      if (url.pathname === '/rubbish-recycling/check-bin-collection-day') {
        expect(url.searchParams.get('blpu_uprn')).toBe('900000001');
        return new Response(HF_PAGE);
      }
      return new Response('nope', { status: 404 });
    }));
    const addresses = await herefordshireAdapter.lookupAddresses(PC);
    expect(addresses).toHaveLength(1);
    expect(await herefordshireAdapter.getCollections(addresses[0])).toHaveLength(3);
  });

  it('throws when the schedule page is missing its block', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>oops</html>')));
    await expect(herefordshireAdapter.getCollections({ uprn: '1', display: 'x', postcode: PC })).rejects.toThrow(
      /no collection block/,
    );
  });
});
