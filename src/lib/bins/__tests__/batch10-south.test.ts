// Synthetic tests for the batch 10 south adapters (Gravesham,
// Rushmoor, Hart). fetch is faked; nothing leaves the process. Postcodes,
// UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { graveshamAdapter, parseGraveshamAddresses, parseGraveshamJobs } from '../adapters/gravesham';
import { parseRushmoorAddresses, parseRushmoorCollections, rushmoorAdapter } from '../adapters/rushmoor';
import { hartAdapter, parseHartAddresses, parseHartCollections } from '../adapters/hart';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T12:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const lookup = (rows: Record<string, unknown>[], error = '') =>
  json({ integration: { transformed: { error, rows_data: Object.fromEntries(rows.map((r, i) => [String(i), r])) } } });

/** Fake fetch that answers each call with the next queued response. */
function queue(...responses: Response[]) {
  const calls: string[] = [];
  const fn = vi.fn(async (url: string | URL) => {
    calls.push(String(url));
    const next = responses.shift();
    if (!next) throw new Error('unexpected fetch');
    return next;
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

const SESSION = () => json({ 'auth-session': 'fake-sid' });

// ── Gravesham ─────────────────────────────────────────────────────────────────

describe('Gravesham', () => {
  it('reads addresses', () => {
    const body = { integration: { transformed: { rows_data: { 0: { display: '3 Example Close', uprn: '900000003' } } } } };
    expect(parseGraveshamAddresses(body, PC)).toEqual([{ uprn: '900000003', display: '3 Example Close', postcode: PC }]);
  });

  it('splits multi-service jobs and drops past dates', () => {
    const body = {
      integration: {
        transformed: {
          rows_data: [
            { Date: '', Name: '', Round: '', Success: 'True' },
            { Date: '2026-12-22T07:00:00', Name: 'Empty Bin FOOD BIN Empty Bin REFUSE 180L ', Success: 'True' },
            { Date: '2027-01-05T07:00:00', Name: 'Empty Bin RECYCLING 240L Empty Bin FOOD BIN ', Success: 'True' },
            { Date: '2026-12-15T07:00:00', Name: 'Empty Bin GARDEN WASTE ', Success: 'True' },
          ],
        },
      },
    };
    const out = parseGraveshamJobs(body, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'food'],
      ['2026-12-22', 'general'],
      ['2027-01-05', 'recycling'],
      ['2027-01-05', 'food'],
    ]);
  });

  it('returns [] for a successful lookup with no jobs', () => {
    const body = { integration: { transformed: { rows_data: [{ Date: '', Name: '', Success: 'True' }] } } };
    expect(parseGraveshamJobs(body, NOW)).toEqual([]);
  });

  it('throws when the job lookup does not succeed', () => {
    const body = { integration: { transformed: { rows_data: [{ Date: '', Name: '', Success: 'False' }] } } };
    expect(() => parseGraveshamJobs(body, NOW)).toThrow();
  });

  it('rejects when the address lookup is refused', async () => {
    queue(SESSION(), new Response('denied', { status: 403 }));
    await expect(graveshamAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws when no collection key is available', async () => {
    queue(SESSION(), lookup([{ tokenString: '' }]));
    await expect(
      graveshamAdapter.getCollections({ uprn: '900000003', display: 'x', postcode: PC }),
    ).rejects.toThrow(/unavailable/);
  });
});

// ── Rushmoor ──────────────────────────────────────────────────────────────────

const RUSHMOOR_BINS = {
  UPRN: '900000004',
  NextCollection: {
    RefuseCollectionBinDate: '2027-01-01T00:00:00',
    RefuseBinExceptionMessage: '',
    RecyclingCollectionDate: '2026-12-25T00:00:00',
    RecyclingExceptionMessage: 'Moved for Christmas',
    GardenWasteCollectionDate: '2027-01-01T00:00:00',
    FoodWasteCollectionDate: null,
  },
  PreviousCollection: {
    RefuseCollectionBinDate: '2026-12-11T00:00:00',
    RecyclingCollectionDate: '2026-12-25T00:00:00',
    GardenWasteCollectionDate: '2026-12-18T00:00:00',
    FoodWasteCollectionDate: '2026-12-18T00:00:00',
  },
};

describe('Rushmoor', () => {
  it('keeps only rows in the searched postcode', () => {
    const rows = [
      { uprn: '900000004', fullAddress: '4 Example Way, Town, ZZ1 1ZZ', postcode: 'ZZ1 1ZZ' },
      { uprn: '900000005', fullAddress: '5 Example Way, Town, ZZ1 1ZX', postcode: 'ZZ1 1ZX' },
    ];
    expect(parseRushmoorAddresses(rows, PC).map(a => a.uprn)).toEqual(['900000004']);
  });

  it('reads both blocks, keeps today, drops the past and dedupes', () => {
    const out = parseRushmoorCollections(RUSHMOOR_BINS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'garden', 'brown'],
      ['2026-12-18', 'food', 'black'],
      ['2026-12-28', 'recycling', 'blue'],
      ['2027-01-04', 'general', 'green'],
      ['2027-01-04', 'garden', 'brown'],
    ]);
    expect(out.find(c => c.bin_type === 'recycling')?.notes).toContain('Moved for Christmas');
  });

  it('decodes the JSON-string collection response', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    queue(json(JSON.stringify(RUSHMOOR_BINS)));
    const out = await rushmoorAdapter.getCollections({ uprn: '900000004', display: 'x', postcode: PC });
    expect(out.length).toBeGreaterThan(0);
  });

  it('returns [] for an empty search', async () => {
    queue(json([]));
    await expect(rushmoorAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects when the address lookup is refused', async () => {
    queue(new Response('denied', { status: 403 }));
    await expect(rushmoorAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Hart ──────────────────────────────────────────────────────────────────────

const hartAjax = (html: string) => json([{ command: 'settings', settings: {} }, { command: 'insert', data: html }]);

const HART_ADDRESSES = `<div id="address--wrapper"><select id="whitespace-address" name="whitespace-address">
<option>Select your address</option>
<option class="address-item" value="900000006" aria-label="6, EXAMPLE GROVE, ZZ1 1ZZ" role="option">6, EXAMPLE GROVE</option>
<option class="address-item" value="900000007" aria-label="7, EXAMPLE GROVE, ZZ1 1ZZ" role="option">7, EXAMPLE GROVE</option>
</select></div>`;

const hartRow = (cls: string, label: string, date: string) => `<tr>
  <td class="bin-service ${cls}">${label}</td>
  <td class="bin-icons"><span class="bin-icon"></span></td>
  <td class="bin-service-day">Monday</td>
  <td class="bin-service-date">${date}</td>
</tr>`;

const HART_DATES = `<div id="bin-collection-dates-content"><table id="bin-collection-dates-table"><tbody>
${hartRow('bin-service-refuse-collection-service bin-service-food-waste-collection-service', 'Refuse &amp; Food Waste', '18 December')}
${hartRow('bin-service-recycling-collection-service bin-service-food-waste-collection-service', 'Recycling &amp; Food Waste', '28 December')}
${hartRow('bin-service-garden-waste-collection-service', 'Garden Waste', '04 January')}
${hartRow('bin-service-refuse-collection-service', 'Refuse', '11 December')}
</tbody></table></div>`;

describe('Hart', () => {
  it('reads address options', () => {
    expect(parseHartAddresses(HART_ADDRESSES, PC)).toEqual([
      { uprn: '900000006', display: '6, EXAMPLE GROVE, ZZ1 1ZZ', postcode: PC },
      { uprn: '900000007', display: '7, EXAMPLE GROVE, ZZ1 1ZZ', postcode: PC },
    ]);
  });

  it('returns [] for the invalid-postcode answer', () => {
    const html = '<div id="address--wrapper"><p class="error-message">Invalid postcode. Please enter your full postcode</p></div>';
    expect(parseHartAddresses(html, PC)).toEqual([]);
  });

  it('throws on an unexpected address page', () => {
    expect(() => parseHartAddresses('<div>Something else</div>', PC)).toThrow();
  });

  it('splits combined services and places year-less dates', () => {
    const out = parseHartCollections(HART_DATES, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-18', 'general'],
      ['2026-12-18', 'food'],
      ['2026-12-28', 'recycling'],
      ['2026-12-28', 'food'],
      ['2027-01-04', 'garden'],
    ]);
  });

  it('throws when the service says it is unavailable', () => {
    const html = '<div id="bin-collection-dates-content"><p>Service is not available at the moment.</p></div>';
    expect(() => parseHartCollections(html, NOW)).toThrow(/unavailable/);
  });

  it('looks up addresses through the Drupal AJAX route', async () => {
    const calls = queue(hartAjax(HART_ADDRESSES));
    await expect(hartAdapter.lookupAddresses('zz11zz')).resolves.toHaveLength(2);
    expect(calls[0]).toContain('/bbd-whitespace/list-addresses');
    expect(calls[0]).toContain('_wrapper_format=drupal_ajax');
  });

  it('rejects when the address lookup is refused', async () => {
    queue(new Response('denied', { status: 403 }));
    await expect(hartAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('rejects on a challenge page', async () => {
    queue(new Response('<html><title>Just a moment...</title></html>', { status: 200 }));
    await expect(hartAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

it('applies the published Rushmoor shifts before filtering past nominal dates',()=>{
  const rows = parseRushmoorCollections({
    PreviousCollection:{RefuseCollectionBinDate:'2026-12-31'},
    NextCollection:{RecyclingCollectionDate:'2027-01-07'},
  },new Date('2027-01-01T12:00Z'));
  expect(rows.map(x=>x.date)).toEqual(['2027-01-02','2027-01-08']);
});

it('does not move a Monday replacement for a Friday round twice',()=>{
  const rows = parseRushmoorCollections({
    PreviousCollection:{RefuseCollectionBinDate:'2026-12-18'},
    NextCollection:{RecyclingCollectionDate:'2026-12-28'},
  },NOW);
  expect(rows.map(x=>x.date)).toEqual(['2026-12-18','2026-12-28']);
});
