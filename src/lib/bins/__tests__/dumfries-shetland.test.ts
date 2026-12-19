import { afterEach, describe, expect, it, vi } from 'vitest';
import {collectionLabel} from '../collection-label';
import {standardContainers} from '../containers';
import {serviceHorizon} from '../service-horizon';
import { dumfriesGallowayAdapter, parseDgIcs } from '../adapters/dumfries-galloway';
import {
  parseShetlandRecord,
  parseShetlandSearch,
  recordUrl,
  shetlandAdapter,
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
    expect(out[1].frequency).toBe('four-weekly');
    expect(out[3].frequency).toBe('unknown');
  });

  it('identifies lids only for matching services and reports the last supplied date',()=>{
    const code='S12000006';
    const rows=parseDgIcs(ICS,NOW).map(c=>({...c,dateSource:'council' as const}));
    for(const row of rows){
      expect(standardContainers(code,row)).toEqual([{kind:'bin',colour:null,lid:row.colour,contents:row.notes}]);
      expect(collectionLabel(code,row).toLowerCase()).toContain(row.colour+' bin lid');
    }
    expect(standardContainers(code,{...rows[1],colour:'blue'})).toEqual([]);
    expect(standardContainers(code,{...rows[1],dateSource:'estimate'})).toEqual([]);
    expect(serviceHorizon(code,rows.reverse(),'2026-12-17')).toContain('21 January');
    expect(serviceHorizon(code,rows,'2027-01-22')).toBeNull();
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
  <dt>Post Codes</dt><dd>ZE9 9ZZ</dd>
  <dt>Vehicle</dt><dd>Lerwick</dd>
  <dt>Calendars</dt><dd>/downloads/file/13129/test /downloads/file/14004/test</dd>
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

  it('matches separate rubbish and recycling weekdays to the calendar and festive moves',()=>{
    const dates=parseShetlandRecord(RECORD_HTML,'ZE9 9ZZ',NOW);
    expect(dates.slice(0,4).map(d=>[d.date,d.colour,d.dateSource])).toEqual([
      ['2026-12-17','unknown','calendar'],
      ['2026-12-20','grey','holiday'],
      ['2026-12-31','unknown','calendar'],
      ['2027-01-04','blue','calendar'],
    ]);
    expect(parseShetlandRecord(RECORD_HTML.replace('Thursday','Friday'),'ZE9 9ZZ',NOW)
      .some(d=>d.date==='2027-01-03')).toBe(true);
  });

  it('rejects adjacent roads, unknown calendars and dates outside the published window',()=>{
    expect(parseShetlandRecord(RECORD_HTML,'ZE9 9ZY',NOW)).toEqual([]);
    expect(parseShetlandRecord(RECORD_HTML.replaceAll('/downloads/','/other/'),'ZE9 9ZZ',NOW)).toEqual([]);
    expect(parseShetlandRecord(RECORD_HTML,'ZE9 9ZZ',new Date('2027-12-20'))).toEqual([]);
  });

  it('does not substitute another postcode when there is no record',async()=>{
    const fetchMock=vi.fn(async()=>textResponse('<p>No results</p>'));
    vi.stubGlobal('fetch',fetchMock);
    expect(await shetlandAdapter.lookupAddresses('ze99zz')).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects non-Shetland postcodes without fetching', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await shetlandAdapter.lookupAddresses('ZZ1 1ZZ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
