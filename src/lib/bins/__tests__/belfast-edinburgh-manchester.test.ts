import { describe, expect, it } from 'vitest';
import { parseManchesterBinData } from '../adapters/manchester';
import {
  hiddenFields,
  parseBelfastAddresses,
  parseBelfastCollections,
  parseBelfastDate,
} from '../adapters/belfast';
import {
  edinburghSchedule,
  edinburghStreams,
  parseDirectoryResults,
  parseRecordFields,
  titleMatchesStreet,
} from '../adapters/edinburgh';

// All fixtures are synthetic: made-up streets, postcodes and ids.

describe('Manchester (Verint bin_checker)', () => {
  it('parses ;-separated DD/MM/YYYY lists per bin', () => {
    const data = {
      uprn: '',
      ahtm_dates_black_bin: '07/01/2027 00:00:00\n \t\t;21/01/2027 00:00:00\n \t\t;',
      ahtm_dates_brown_commingled_bin: '14/01/2027 00:00:00\n;28/01/2027 00:00:00\n;',
      ahtm_dates_blue_pulpable_bin: '07/01/2027 00:00:00;21/01/2027 00:00:00;',
      ahtm_dates_green_organic_bin: '07/01/2027 00:00:00;14/01/2027 00:00:00;21/01/2027 00:00:00;',
      txt_col_service_type: 'individual',
    };
    const out = parseManchesterBinData(data);
    expect(out).toHaveLength(9);
    expect(out[0].date).toBe('2027-01-07');
    expect(out.filter(c => c.colour === 'grey').map(c => c.date)).toEqual(['2027-01-07', '2027-01-21']);
    expect(out.find(c => c.colour === 'grey')?.frequency).toBe('fortnightly');
    expect(out.find(c => c.colour === 'green')).toMatchObject({ bin_type: 'garden', frequency: 'weekly' });
    // brown and blue recycling on different days both survive
    expect(out.filter(c => c.bin_type === 'recycling')).toHaveLength(4);
  });

  it('returns nothing for empty fields', () => {
    expect(parseManchesterBinData({ ahtm_dates_black_bin: '' })).toEqual([]);
  });
});

describe('Belfast (WebForms)', () => {
  const addressPage = `
    <input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="abc&#43;/def==" />
    <input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="xyz" />
    <select size="1" name="ctl00$MainContent$lstAddresses" id="lstAddresses">
      <option value="100000001">1 EXAMPLE STREET, BELFAST, BT0 0AA</option>
      <option value="100000002">2 EXAMPLE STREET, BELFAST, BT0 0AA</option>
    </select>`;

  it('reads hidden fields with entities decoded', () => {
    expect(hiddenFields(addressPage)).toEqual({ __VIEWSTATE: 'abc+/def==', __EVENTVALIDATION: 'xyz' });
  });

  it('parses the address list', () => {
    expect(parseBelfastAddresses(addressPage, 'BT0 0AA')).toEqual([
      { uprn: '100000001', display: '1 EXAMPLE STREET, BELFAST, BT0 0AA', postcode: 'BT0 0AA' },
      { uprn: '100000002', display: '2 EXAMPLE STREET, BELFAST, BT0 0AA', postcode: 'BT0 0AA' },
    ]);
  });

  it('parses "Wed Dec 23 2026" dates', () => {
    expect(parseBelfastDate('Wed Dec 23 2026 ')).toBe('2026-12-23');
    expect(parseBelfastDate('Mon Feb 30 2026')).toBeNull();
  });

  it('uses only the next date in each service row', () => {
    const html = `<table class="table">
      <tr><th scope="col">Type of bin</th><th scope="col">Day(s) </th><th scope="col">How often?</th><th scope="col">Next collection</th></tr>
      <tr><td>General waste bin</td><td> Wednesday</td><td>Fortnightly</td><td>Wed Jan 06 2027 </td></tr>
      <tr><td>Recycling bin</td><td> Wednesday</td><td>Fortnightly</td><td>Wed Jan 13 2027 </td></tr>
      <tr><td>Glass box</td><td> Friday</td><td>Every four weeks</td><td>Fri Jan 15 2027 </td></tr>
    </table>`;
    const out = parseBelfastCollections(html,new Date('2026-12-18T10:00Z'));
    const general = out.filter(c => c.bin_type === 'general');
    expect(general.map(c => c.date)).toEqual(['2027-01-06']);
    expect(out.filter(c => c.bin_type === 'recycling')[0]).toMatchObject({ date: '2027-01-13', colour: 'blue' });
    // unknown frequency: only the stated next date
    expect(out.filter(c => c.bin_type === 'glass')).toEqual([
      { bin_type: 'glass', date: '2027-01-15', colour: 'purple', frequency: 'unknown', notes: 'Glass box (Friday)', dateSource:'council' },
    ]);
  });
});

describe('Edinburgh (street directory)', () => {
  it('parses directory search results and record fields', () => {
    const results = `<ul class="list list--record"><li class="list__item"><a class="list__link" href="/directory-record/1000001/example-street">Example Street</a></li><li class="list__item"><a class="list__link" href="/directory-record/1000002/example-street-1-9">Example Street 1-9</a></li><li><a class="list__link" href="/directory-record/1000003/example-streetside">Example Streetside</a></li></ul>`;
    const recs = parseDirectoryResults(results);
    expect(recs).toEqual([
      { path: '1000001/example-street', title: 'Example Street' },
      { path: '1000002/example-street-1-9', title: 'Example Street 1-9' },
      { path: '1000003/example-streetside', title: 'Example Streetside' },
    ]);
    expect(recs.filter(r => titleMatchesStreet(r.title, 'Example Street')).length).toBe(2);
    expect(titleMatchesStreet("St Example's Road", "Saint Example's Road")).toBe(true);

    const record = `<dl>
      <dt class="definition__heading">
        Street
      </dt>
      <dd class="definition__content definition__content--text-box"> Example Street </dd>
      <dt class="definition__heading">Calendar code</dt>
      <dd class="definition__content">Tue_2</dd></dl>`;
    expect(parseRecordFields(record)).toEqual({ street: 'Example Street', 'calendar code': 'Tue_2' });
  });

  // Calendar facts from the 2026 PDFs: Tue_2 → grey Tue 13 Jan, green+glass Tue 6 Jan;
  // Wed_1GTue_2 → grey Wed 7 Jan, green Wed 14 Jan, glass Tue 13 Jan;
  // Fri_Box → glass Fri 9 Jan, mixed recycling Fri 16 Jan.
  const jan5 = new Date(Date.UTC(2026, 0, 5));
  const dates = (code: Record<string, string>, type: string, food?: string) =>
    edinburghSchedule(edinburghStreams(code, food), jan5)
      .filter(c => c.bin_type === type).map(c => c.date).slice(0, 2);

  it('places a kerbside "_2" code on the right weeks', () => {
    const f = { 'calendar code': 'Tue_2' };
    expect(dates(f, 'general')).toEqual(['2026-01-13', '2026-01-27']);
    expect(dates(f, 'recycling')).toEqual(['2026-01-06', '2026-01-20']);
    expect(dates(f, 'glass')).toEqual(['2026-01-06', '2026-01-20']);
  });

  it('handles a separate glass day code', () => {
    const f = { 'calendar code': 'Wed_1GTue_2' };
    expect(dates(f, 'general')).toEqual(['2026-01-07', '2026-01-21']);
    expect(dates(f, 'recycling')).toEqual(['2026-01-14', '2026-01-28']);
    expect(dates(f, 'glass')).toEqual(['2026-01-13', '2026-01-27']);
  });

  it('treats letter suffixes as the base code and adds weekly food', () => {
    const f = { 'calendar code': 'Fri_1A' };
    expect(dates(f, 'general')).toEqual(['2026-01-09', '2026-01-23']);
    expect(dates(f, 'food', 'Monday')).toEqual(['2026-01-05', '2026-01-12']);
  });

  it('handles box-only streets', () => {
    const f = { 'box collection day': 'Friday', 'box url': 'https://example.invalid/cal' };
    expect(dates(f, 'glass')).toEqual(['2026-01-09', '2026-01-23']);
    expect(dates(f, 'recycling')).toEqual(['2026-01-16', '2026-01-30']);
    expect(dates(f, 'general')).toEqual([]);
  });

  it('returns nothing for an unknown record', () => {
    expect(edinburghStreams({ 'calendar code': 'Communal' }, 'Monday')).toEqual([]);
  });

  it('keeps the cycle across the year end', () => {
    // Tue_2 grey on 29 Dec 2026 (PDF) → next grey 12 Jan 2027
    const out = edinburghSchedule(edinburghStreams({ 'calendar code': 'Tue_2' }), new Date(Date.UTC(2026, 11, 28)))
      .filter(c => c.bin_type === 'general').map(c => c.date);
    expect(out.slice(0, 2)).toEqual(['2026-12-29', '2027-01-12']);
  });
});

it('distinguishes Christmas bins and Bryson boxes and drops completed days',()=>{
  const html='<table><tr><th>Type of bin</th></tr>'+['General waste bin','Bryson recycling box'].map(label=>
    '<tr><td>'+label+'</td><td>Friday</td><td>Weekly</td><td>Fri Dec 25 2026</td></tr>').join('')+'</table>';
  expect(parseBelfastCollections(html,new Date('2026-12-18')).map(c=>c.date)).toEqual(['2026-12-19','2026-12-27']);
  expect(parseBelfastCollections(html,new Date('2026-12-20')).map(c=>c.date)).toEqual(['2026-12-27']);
});
