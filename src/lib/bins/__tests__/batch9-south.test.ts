// Synthetic tests for the batch 9 south adapters (Fareham). fetch is
// faked; nothing leaves the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  calendarToCollections,
  farehamAdapter,
  mergeCollections,
  parseCsv,
  parseRows,
  rowToCollections,
} from '../adapters/fareham';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── Fareham ───────────────────────────────────────────────────────────────────

const CSV_HEADER =
  '"Address","Bin_Collection_Information","Food Waste Collected On","Garden Waste Bin Day<br />(see notes above)","Calendar"';
const csvRow = (addr: string, ref: string, info: string, garden: string) =>
  `"${addr}","${info}","Wednesday","${garden}","<a target='_blank' href='https://www.fareham.gov.uk/bincalendar/intro.aspx?ref=${ref}'>view calendar</a>"`;
const FAREHAM_CSV = [
  CSV_HEADER,
  csvRow('1 EXAMPLE ROAD, FAREHAM, ZZ1 1ZZ', '900000001', ' 24/12/2026 (Refuse) and 31/12/2026 (Recycling)', 'Friday 08/01/2027'),
  csvRow('2 EXAMPLE ROAD, FAREHAM, ZZ1 1ZZ', '900000002', ' 31/12/2026 (Recycling) and 24/12/2026 (Refuse)', 'Friday 08/01/2027'),
  csvRow('3 OTHER ROAD, FAREHAM, ZZ1 1ZX', '900000003', ' 24/12/2026 (Refuse) and 31/12/2026 (Recycling)', ''),
].join('\r\n');

const CALENDAR = `<html><body>
<table><caption>December 2026</caption><tbody>
<tr><td>&#160;</td><td >1</td><td class="recycle">2</td><td >3</td></tr>
<tr><td >8</td><td class="refuse">9</td></tr>
<tr><td class="refuse">23</td><td class="grey">24</td></tr>
</tbody></table>
<table><caption>January 2027</caption><tbody>
<tr><td class="grey">1</td><td class="recycle">13</td><td class="refuse">20</td></tr>
</tbody></table>
<table class="legend"><caption>Legend</caption><tbody><tr><td class="refuse">1</td><td>refuse</td></tr></tbody></table>
</body></html>`;

describe('Fareham parsing', () => {
  it('parses quoted CSV with commas inside fields', () => {
    expect(parseCsv('"a, b","c ""q"""\r\n"d",e\n')).toEqual([['a, b', 'c "q"'], ['d', 'e']]);
  });

  it('keeps rows in the searched postcode and reads the calendar ref', () => {
    const rows = parseRows(FAREHAM_CSV, PC);
    expect(rows.map(r => r.ref)).toEqual(['900000001', '900000002']);
  });

  it('throws on a response that is not the bin CSV', () => {
    expect(() => parseRows('<html>error</html>', PC)).toThrow();
  });

  it('reads next refuse, recycling and garden dates from a row', () => {
    const [row] = parseRows(FAREHAM_CSV, PC);
    const out = rowToCollections(row, new Date('2026-12-17T12:00:00Z'));
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-24', 'general'],
      ['2026-12-31', 'recycling'],
      ['2027-01-08', 'garden'],
    ]);
  });

  it('reads marked days from the calendar tables, ignoring grey and legend cells', () => {
    const out = calendarToCollections(CALENDAR);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-02', 'recycling'],
      ['2026-12-09', 'general'],
      ['2026-12-23', 'general'],
      ['2027-01-13', 'recycling'],
      ['2027-01-20', 'general'],
    ]);
  });

  it('merges, drops past dates (London time) and sorts', () => {
    const [row] = parseRows(FAREHAM_CSV, PC);
    const now = new Date('2026-12-17T12:00:00Z');
    const out = mergeCollections([rowToCollections(row, now), calendarToCollections(CALENDAR)], now);
    expect(out.map(c => c.date)).toEqual(['2026-12-23', '2026-12-24', '2026-12-31', '2027-01-08', '2027-01-13', '2027-01-20']);
  });
});

describe('farehamAdapter', () => {
  function stub(csvStatus = 200) {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('search_data.aspx')) {
        expect(url).toContain('type=CSV');
        expect(url).toContain('Road%20or%20Postcode=ZZ1%201ZZ');
        return new Response(csvStatus === 200 ? FAREHAM_CSV : 'Forbidden', { status: csvStatus });
      }
      if (url.includes('/bincalendar/intro.aspx?ref=900000001')) return new Response(CALENDAR, { status: 200 });
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('looks up addresses for a postcode', async () => {
    stub();
    const out = await farehamAdapter.lookupAddresses('zz1  1zz');
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, Fareham', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Fareham', postcode: PC },
    ]);
  });

  it('returns [] when the council has no properties for the postcode', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(CSV_HEADER + '\r\n', { status: 200 })));
    expect(await farehamAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('rejects when the address lookup is refused with a 403', async () => {
    stub(403);
    await expect(farehamAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on a server error rather than returning no addresses', async () => {
    stub(500);
    await expect(farehamAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });

  it('gets upcoming collections for an address', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T12:00:00Z'));
    stub();
    const out = await farehamAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out[0]).toMatchObject({ date: '2026-12-23', bin_type: 'general', colour: 'green' });
    expect(out.some(c => c.bin_type === 'garden')).toBe(true);
    expect(out.every(c => c.date >= '2026-12-17')).toBe(true);
  });
});

