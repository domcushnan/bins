import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseAddresses as abcAddresses,
  parseCollections as abcCollections,
} from '../adapters/armagh-banbridge-craigavon';
import { eastLothianAdapter } from '../adapters/east-lothian';
import { wirralAdapter } from '../adapters/wirral';
import { parseAddressOptions as nlOptions } from '../adapters/north-lanarkshire';
import {
  parseAddresses as slAddresses,
  parseCollections as slCollections,
} from '../adapters/south-lanarkshire';
import {
  parseCollectionData as traffordData,
  propertyToCollections as traffordCollections,
  traffordAdapter,
  upcomingWeekdays,
} from '../adapters/trafford';
import { parseLocalGovAddresses, parseLocalGovCollections } from '../factories/localgov-waste';

// All fixtures are synthetic: made-up streets and fake UPRNs.

function htmlResponse(body: string): Response {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Armagh Banbridge Craigavon', () => {
  it('parses the address dropdown, skipping the placeholder', () => {
    const html = `<select name="address" class="select-css">
      <option value="">Select your address</option>
      <option value="100000000001">1 EXAMPLE STREET, TESTTOWN</option>
      <option value="100000000002">2 EXAMPLE STREET, TESTTOWN</option>
    </select>`;
    const out = abcAddresses(html, 'BT00 0AA');
    expect(out).toEqual([
      { uprn: '100000000001', display: '1 EXAMPLE STREET, TESTTOWN', postcode: 'BT00 0AA' },
      { uprn: '100000000002', display: '2 EXAMPLE STREET, TESTTOWN', postcode: 'BT00 0AA' },
    ]);
  });

  it('collects every date under each coloured heading', () => {
    const html = `
      <div class="heading bg-black"><h2><i class="fa fa-trash"></i> Domestic Collections</h2></div>
      <div><h4><i class="fa fa-calendar"></i> Wednesday 23/12/2026 </h4></div>
      <div><h4><i class="fa fa-calendar"></i> Wednesday 06/01/2027 </h4></div>
      <div class="heading bg-green"><h2>Recycling Collections</h2></div>
      <div><h4>Wednesday 30/12/2026</h4></div>
      <div class="heading bg-brown"><h2>Garden &amp; Food Collections</h2></div>
      <div><h4>Thursday 07/01/2027</h4></div>`;
    const out = abcCollections(html);
    expect(out).toEqual([
      { bin_type: 'general', date: '2026-12-23', colour: 'black', frequency: 'fortnightly' },
      { bin_type: 'general', date: '2027-01-06', colour: 'black', frequency: 'fortnightly' },
      { bin_type: 'recycling', date: '2026-12-30', colour: 'green', frequency: 'fortnightly' },
      { bin_type: 'garden', date: '2027-01-07', colour: 'brown', frequency: 'fortnightly' },
    ]);
  });
});

describe('LocalGov Drupal waste module (East Lothian, Wirral)', () => {
  const findHtml = `<select class="waste-address form-select" name="uprn">
    <option value=""  selected="selected">- Select -</option>
    <option value="100000000001" >1 Example Street, Testtown</option>
    <option value="100000000002" >2 Example Street, Testtown</option>
  </select>`;

  it('parses option values that have a space before the closing bracket', () => {
    expect(parseLocalGovAddresses(findHtml, 'EH00 0AA').map(a => a.uprn)).toEqual([
      '100000000001',
      '100000000002',
    ]);
  });

  it('accepts ISO and dd-mm-yyyy datetime attributes', () => {
    const html = `
      <li class="waste-collection__day"><span class="waste-collection__day--day"><time datetime="2026-12-23">23</time></span>
        <span class="waste-collection__day--type"> Grey recycling </span>
        <span class="waste-collection__day--colour waste-collection__day--grey">Grey</span></li>
      <li class="waste-collection__day"><span class="waste-collection__day--day"><time datetime="30-12-2026">30</time></span>
        <span class="waste-collection__day--type"> Green non-recyclable </span>
        <span class="waste-collection__day--colour waste-collection__day--green">Green</span></li>`;
    const out = parseLocalGovCollections(html);
    expect(out.map(c => [c.date, c.colour])).toEqual([
      ['2026-12-23', 'grey'],
      ['2026-12-30', 'green'],
    ]);
  });

  it('East Lothian runs find → view and maps non-recyclable to general', async () => {
    const viewHtml = `
      <li class="waste-collection__day"><span class="waste-collection__day--day"><time datetime="2026-12-23">23</time></span>
        <span class="waste-collection__day--type"> Food waste and recycling </span>
        <span class="waste-collection__day--colour waste-collection__day--recycling">Recycling</span></li>
      <li class="waste-collection__day"><span class="waste-collection__day--day"><time datetime="2026-12-24">24</time></span>
        <span class="waste-collection__day--type"> Non recyclable waste </span>
        <span class="waste-collection__day--colour waste-collection__day--green_bin">Green bin</span></li>`;
    const fetchMock = vi.fn(async (url: string) =>
      htmlResponse(String(url).includes('/find?') ? findHtml : viewHtml),
    );
    vi.stubGlobal('fetch', fetchMock);

    const addrs = await eastLothianAdapter.lookupAddresses('EH00 0AA');
    expect(addrs).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://www.eastlothian.gov.uk/waste-collection-schedule/find?postcode=EH00%200AA',
    );

    const cols = await eastLothianAdapter.getCollections(addrs[0]);
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      'https://www.eastlothian.gov.uk/waste-collection-schedule/view/100000000001',
    );
    expect(cols.map(c => [c.bin_type, c.date, c.colour])).toEqual([
      ['recycling', '2026-12-23', 'blue'],
      ['general', '2026-12-24', 'green'],
    ]);
  });

  it('Wirral uses the new www.wirral.gov.uk schedule path', async () => {
    const viewHtml = `
      <li class="waste-collection__day"><span class="waste-collection__day--day"><time datetime="07-01-2027">07</time></span>
        <span class="waste-collection__day--type"> Grey food waste </span>
        <span class="waste-collection__day--colour waste-collection__day--small_grey">Small grey</span></li>`;
    const fetchMock = vi.fn(async (url: string) =>
      htmlResponse(String(url).includes('/find?') ? findHtml : viewHtml),
    );
    vi.stubGlobal('fetch', fetchMock);

    const addrs = await wirralAdapter.lookupAddresses('CH00 0AA');
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'https://www.wirral.gov.uk/bins-and-recycling/bin-collection-dates/find?postcode=',
    );
    const cols = await wirralAdapter.getCollections(addrs[0]);
    expect(cols).toEqual([
      { bin_type: 'food', date: '2027-01-07', colour: 'grey', frequency: 'fortnightly', notes: 'Grey food waste' },
    ]);
  });
});

describe('North Lanarkshire', () => {
  it('parses Drupal AJAX address options (value is the address text)', () => {
    const html = `<select name="address_finder[address_select][address_options]">
      <option value=""  selected="selected">Select an address</option>
      <option value="1, EXAMPLE STREET, TESTTOWN, ML0 0AA" >1, Example Street, Testtown</option>
      <option value="2, EXAMPLE STREET, TESTTOWN, ML0 0AA" >2, Example Street, Testtown</option>
    </select>`;
    expect(nlOptions(html)).toEqual([
      { value: '1, EXAMPLE STREET, TESTTOWN, ML0 0AA', label: '1, Example Street, Testtown' },
      { value: '2, EXAMPLE STREET, TESTTOWN, ML0 0AA', label: '2, Example Street, Testtown' },
    ]);
  });
});

describe('South Lanarkshire', () => {
  it('parses XFP property options, skipping placeholder and "cannot find"', () => {
    const html = `<select class="form__select" name="qe_1_0">
      <option value="" selected="selected">Please choose...</option>
      <option value="100000000001" data-xfp="true">1 Example Street, Testtown, ML0 0AA</option>
      <option value="111111" data-xfp="false">I cannot find my property</option>
    </select>`;
    expect(slAddresses(html, 'ML0 0AA')).toEqual([
      { uprn: '100000000001', display: '1 Example Street, Testtown, ML0 0AA', postcode: 'ML0 0AA' },
    ]);
  });

  it('parses the #bin-table next-date rows and ignores empty ones', () => {
    const html = `<table id="bin-table"><tbody>
      <tr><th>Bin colour</th><th>Type of bin</th><th>Collection day and date</th></tr>
      <tr><td><img alt="Black bin"></td><td><p><a href="#">Black/green bin - non-recyclable waste</a></p></td><td><h4>30/12/2026</h4></td></tr>
      <tr><td><img alt="Blue bin"></td><td><p><a href="#">Blue bin - paper and card recycling</a></p></td><td><h4>23/12/2026</h4></td></tr>
      <tr><td><img alt="Grey bin"></td><td><p><a href="#">Grey bin - glass, cans and plastics</a></p><p>No ceramic.</p></td><td><h4>06/01/2027</h4></td></tr>
      <tr><td><img alt="Red bin"></td><td><p><a href="#">Burgundy bin - food and garden waste</a></p></td><td><h4></h4></td></tr>
    </tbody></table>`;
    expect(slCollections(html).map(c => [c.bin_type, c.date, c.colour])).toEqual([
      ['general', '2026-12-30', 'black'],
      ['recycling', '2026-12-23', 'blue'],
      ['glass', '2027-01-06', 'grey'],
    ]);
  });
});

describe('Trafford', () => {
  const props = [
    {
      Id: '100000000001',
      Address: '1 Example Street, Testtown, TT0 0AA',
      Collections: [
        {
          Description: 'Your collection day is:',
          CollectionDay: 'Thursday',
          CalendarLink: 'https://www.example.gov.uk/calendar THUR-A.pdf',
          CalendarLinkText: 'Download your calendar',
          ExtraInformation: null,
        },
      ],
    },
  ];
  const html = `<script>const collectionData = JSON.parse(${JSON.stringify(JSON.stringify(props))});</script>`;

  it('extracts the embedded collectionData JSON', () => {
    expect(traffordData(html)).toEqual(props);
  });

  it('expands the collection weekday into upcoming dates', () => {
    // 2026-12-17 is a Thursday.
    expect(upcomingWeekdays('Thursday', 3, new Date(2026, 11, 17))).toEqual([
      '2026-12-17',
      '2026-12-24',
      '2026-12-31',
    ]);
    expect(upcomingWeekdays('Monday', 1, new Date(2026, 11, 17))).toEqual(['2026-12-21']);
    const cols = traffordCollections(props[0], new Date(2026, 11, 17));
    expect(cols).toHaveLength(4);
    expect(cols[0]).toMatchObject({ bin_type: 'other', date: '2026-12-17', frequency: 'weekly' });
  });

  it('looks up and matches the address by Id', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => htmlResponse(html)));
    const addrs = await traffordAdapter.lookupAddresses('TT0 0AA');
    expect(addrs).toEqual([
      { uprn: '100000000001', display: '1 Example Street, Testtown, TT0 0AA', postcode: 'TT0 0AA', traffordWeekday: 'thursday', traffordRound:null, traffordRoundVersion:2 },
    ]);
    const cols = await traffordAdapter.getCollections(addrs[0]);
    expect(cols.length).toBe(4);
  });
});

it('keeps East Lothian weekly food and recycling distinct from three-week refuse',async()=>{
  const html=[['2026-12-22','Food waste and recycling'],['2026-12-23','Non recyclable waste'],
    ['2026-12-29','Food waste and recycling'],['2027-01-13','Non recyclable waste']]
    .map(([d,t])=>`<li class="waste-collection__day"><time datetime="${d}"></time><span class="waste-collection__day--type">${t}</span></li>`).join('');
  vi.stubGlobal('fetch',vi.fn(async()=>htmlResponse(html)));
  const rows=await eastLothianAdapter.getCollections({postcode:'EH00 0AA',uprn:'123',display:'Example'});
  expect(rows.map(c=>c.frequency)).toEqual(['weekly','three-weekly','weekly','three-weekly']);
});
