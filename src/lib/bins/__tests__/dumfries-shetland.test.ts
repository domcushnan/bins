import { afterEach, describe, expect, it, vi } from 'vitest';
import { dumfriesGallowayAdapter, parseDgIcs } from '../adapters/dumfries-galloway';
import {
  parseShetlandRecord,
  parseShetlandSearch,
  recordUrl,
  shetlandAdapter,
  upcomingWeekdayDates,
} from '../adapters/shetland';

// All fixtures are synthetic: made-up postcodes, streets and ids.

afterEach(() => {
  vi.unstubAllGlobals();
});

function textResponse(body: string, type = 'text/html'): Response {
  return new Response(body, { status: 200, headers: { 'Content-Type': type } });
}

const NOW = new Date('2026-12-17T12:00:00Z'); // a Thursday

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:spatie/icalendar-generator',
  'BEGIN:VEVENT',
  'SUMMARY:Grey lidded bins for Non-recyclable waste',
  '  for collection.',
  'DTSTART;TZID=Europe/London:20261204T060000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'SUMMARY:Grey lidded bins for Non-recyclable waste for collection.',
  'DTSTART;TZID=Europe/London:20261218T060000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'SUMMARY:Red lidded bins for Cans and plastics for collection.',
  'DTSTART;TZID=Europe/London:20261224T060000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'SUMMARY:Grey lidded bins for Non-recyclable waste for collection.',
  'DTSTART;TZID=Europe/London:20270101T060000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'SUMMARY:Blue lidded bins for Paper and cardboard for collection.',
  'DTSTART;TZID=Europe/London:20270107T060000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'SUMMARY:Red lidded bins for Cans and plastics for collection.',
  'DTSTART;TZID=Europe/London:20270121T060000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'SUMMARY:Download your bin collection calendar',
  'DTSTART;TZID=Europe/London:20270301T060000',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

describe('Dumfries and Galloway ICS feed', () => {
  it('returns upcoming collections across the year rollover, skipping past and non-bin events', () => {
    const out = parseDgIcs(ICS, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'general', 'grey'],
      ['2026-12-24', 'recycling', 'red'],
      ['2027-01-01', 'general', 'grey'],
      ['2027-01-07', 'recycling', 'blue'],
      ['2027-01-21', 'recycling', 'red'],
    ]);
    expect(out[0].notes).toBe('Non-recyclable waste');
    expect(out[0].frequency).toBe('fortnightly');
    expect(out[1].frequency).toBe('monthly');
  });

  it('returns [] for an empty calendar (no schedule for the property)', () => {
    const empty = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
    expect(parseDgIcs(empty, NOW)).toEqual([]);
    expect(parseDgIcs('<html>error</html>', NOW)).toEqual([]);
  });

  it('getCollections fetches the download/{uprn} feed', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const fetchMock = vi.fn(async () => textResponse(ICS, 'text/calendar'));
    vi.stubGlobal('fetch', fetchMock);
    const out = await dumfriesGallowayAdapter.getCollections({
      uprn: '100000000001', display: '1 Example Street, Testtown', postcode: 'ZZ1 1ZZ',
    });
    vi.useRealTimers();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/waste-collection-schedule\/download\/100000000001$/);
    expect(out).toHaveLength(5);
  });
});

const SEARCH_HTML = `<ul class="list list--record">
  <li class="list__item"><a class="list__link" href="/directory-record/101/example-road">Example Road</a></li>
  <li class="list__item"><a class="list__link" href="/directory-record/102/sample-lane">Sample &amp; Lane</a></li>
</ul>`;

const RECORD_HTML = `<dl class="definition">
  <dt class="definition__heading">Street Name / House Name</dt>
  <dd class="definition__content">Example Road</dd>
  <dt class="definition__heading">
      Recycling Collection Day
  </dt>
  <dd class="definition__content definition__content--text-box">
      Monday
  </dd>
  <dt class="definition__heading">Rubbish Collection Day</dt>
  <dd class="definition__content definition__content--text-box">Thursday</dd>
  <dt class="definition__heading">Christmas Collection Schedule</dt>
  <dd class="definition__content"><a href="https://example.invalid/christmas">link</a></dd>
</dl>`;

describe('Shetland directory', () => {
  it('parses search results into id/slug uprns', () => {
    expect(parseShetlandSearch(SEARCH_HTML, 'ZZ1 1ZZ')).toEqual([
      { uprn: '101/example-road', display: 'Example Road', postcode: 'ZZ1 1ZZ' },
      { uprn: '102/sample-lane', display: 'Sample & Lane', postcode: 'ZZ1 1ZZ' },
    ]);
    expect(parseShetlandSearch('<p>No results</p>', 'ZZ1 1ZZ')).toEqual([]);
  });

  it('builds record URLs for new and legacy uprns', () => {
    expect(recordUrl({ uprn: '101/example-road', display: 'x', postcode: '' }))
      .toBe('https://www.shetland.gov.uk/directory-record/101/example-road');
    expect(recordUrl({ uprn: '101', display: 'Example Road', postcode: '' }))
      .toBe('https://www.shetland.gov.uk/directory-record/101/example-road');
    expect(recordUrl({ uprn: 'abc', display: 'x', postcode: '' })).toBeNull();
  });

  it('projects weekdays including today, in London time', () => {
    expect(upcomingWeekdayDates('Thursday', 2, NOW)).toEqual(['2026-12-17', '2026-12-24']);
    expect(upcomingWeekdayDates('monday', 1, NOW)).toEqual(['2026-12-21']);
    expect(upcomingWeekdayDates('Someday', 1, NOW)).toEqual([]);
  });

  it('parses <dt>/<dd> collection days', () => {
    const out = parseShetlandRecord(RECORD_HTML, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-17', 'general'],
      ['2026-12-21', 'recycling'],
      ['2026-12-24', 'general'],
      ['2026-12-28', 'recycling'],
    ]);
  });

  it('falls back to the nearest postcode with a record', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('api.postcodes.io')) {
        return textResponse(JSON.stringify({
          result: [{ postcode: 'ZE9 9ZZ' }, { postcode: 'ZE9 9ZY' }, { postcode: 'ZE9 9ZX' }],
        }), 'application/json');
      }
      if (url.includes('keywords=ZE9+9ZX')) return textResponse(SEARCH_HTML);
      return textResponse('<p>No results</p>');
    }));
    const out = await shetlandAdapter.lookupAddresses('ze99zz');
    expect(out.map(a => a.uprn)).toEqual(['101/example-road', '102/sample-lane']);
    expect(out[0].postcode).toBe('ZE9 9ZZ');
    // The queried postcode itself is not searched twice.
    expect(urls.filter(u => u.includes('keywords=ZE9+9ZZ'))).toHaveLength(1);
  });

  it('rejects non-Shetland postcodes without fetching', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await shetlandAdapter.lookupAddresses('ZZ1 1ZZ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
