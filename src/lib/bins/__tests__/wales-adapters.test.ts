// Synthetic tests for the Caerphilly, Ceredigion and Rhondda Cynon Taf
// adapters. fetch is faked; nothing leaves the process. All addresses, IDs
// and postcodes are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { caerphillyAdapter } from '../adapters/caerphilly';
import { addressesFromOptions } from '../adapters/ceredigion';
import { rhonddaCynonTafAdapter } from '../adapters/rhondda-cynon-taf';

const PC = 'ZZ1 1ZZ';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Caerphilly (Recollect)', () => {
  const PLACE = '00000000-0000-0000-0000-000000000001';

  function stubRecollect(status = 200) {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('/address-suggest')) {
        return Response.json([{ type: 'place_qualifier', qualifier_id: '123', name: PC }]);
      }
      if (url.includes('/place_calendar.json')) {
        return Response.json({
          sections: [
            { class: 'QualifiedPlaces', rows: [
              { label: '1 Example Street', place_id: `${PLACE}:12345:TestArea` },
              { label: '2 Example Street', place_id: '00000000-0000-0000-0000-000000000002:12346:TestArea' },
            ] },
          ],
        }, { status });
      }
      if (url.includes(`/places/${PLACE}/`)) {
        return Response.json({
          events: [
            { day: '2030-01-07', zone_id: 9, flags: [
              { name: 'RECYCLING', event_type: 'pickup' },
              { name: 'FOOD', event_type: 'pickup' },
            ] },
            { day: '2030-01-14', zone_id: 9, flags: [{ name: 'REFUSE', event_type: 'pickup' }] },
          ],
          zones: { 9: { loc_title: { 'en-GB': 'cr1 mon wkly-foo wk1-ref' } } },
        });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it.each([401,403,429])('stops on refused calendar response %i', async status=>{
    const request = stubRecollect(status);
    await expect(caerphillyAdapter.lookupAddresses(PC)).rejects.toThrow(/refused/);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('reads addresses from a successful public calendar response', async () => {
    stubRecollect();
    const addresses = await caerphillyAdapter.lookupAddresses(PC);
    expect(addresses).toEqual([
      { uprn: PLACE, display: '1 Example Street', postcode: PC },
      { uprn: '00000000-0000-0000-0000-000000000002', display: '2 Example Street', postcode: PC },
    ]);
  });

  it('turns pickup events into collections', async () => {
    stubRecollect();
    const collections = await caerphillyAdapter.getCollections({ uprn: PLACE, display: '1 Example Street', postcode: PC });
    expect(collections.map(c => [c.date, c.bin_type, c.frequency])).toEqual([
      ['2030-01-07', 'recycling', 'weekly'],
      ['2030-01-07', 'food', 'weekly'],
      ['2030-01-14', 'general', 'fortnightly'],
    ]);
  });
});

describe('Ceredigion (Ebase options)', () => {
  it('keeps the first address, whose option value is "0"', () => {
    const addresses = addressesFromOptions([
      { value: '', text: 'Please select' },
      { value: '0', text: '1 Example Street, Testville' },
    ], 'zz1 1zz');
    expect(addresses).toEqual([
      { uprn: '1 Example Street, Testville', display: '1 Example Street, Testville', postcode: PC },
    ]);
  });

  it('drops blank and placeholder options', () => {
    expect(addressesFromOptions([
      { value: '', text: 'Select Address' },
      { value: '1', text: '   ' },
    ], PC)).toEqual([]);
  });
});

describe('Rhondda Cynon Taf', () => {
  const PAGE = 'https://www.rctcbc.gov.uk/EN/Resident/RecyclingandWasteServices/Findyourrecyclingandwastecollectionday.aspx';

  const addressHtml = `
    <select name="SelectedAddress" class="form-control">
      <option> Please select an address</option>
      <option value="100000000001">1 Example Street, Testville, ${PC} </option>
      <option value="100000000002">2 Example Street, Testville, ${PC} </option>
    </select>`;

  const collectionHtml = `
    <table class="waste-table noPrint"><thead><tr><th>Bin</th><th>Next Collection</th></tr></thead>
    <tbody>
      <tr> <td class='blackbag-tablecell'><a href='#'>Black Bags</a></td><td>6 days' time, Wednesday 9th of  January 2030</td></tr>
      <tr> <td class='recycling-tablecell'><a href='#'>Recycling</a></td><td>Tomorrow, Thursday 3rd of January 2030</td></tr>
      <tr> <td class='foodwaste-tablecell'><a href='#'>Food Waste</a></td><td>Tomorrow, Thursday 3rd of January 2030</td></tr>
    </tbody></table>`;

  function stubRct() {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (!url.startsWith(PAGE)) return new Response('moved', { status: 404 });
      if (url.includes('?Postcode=')) return new Response(addressHtml);
      if (url.includes('?uprn=100000000001')) return new Response(collectionHtml);
      return new Response('<p>nothing</p>');
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('looks addresses up on the current page URL', async () => {
    const fetchMock = stubRct();
    const addresses = await rhonddaCynonTafAdapter.lookupAddresses(PC);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${PAGE}?Postcode=ZZ1%201ZZ`);
    expect(addresses).toEqual([
      { uprn: '100000000001', display: `1 Example Street, Testville, ${PC}`, postcode: PC },
      { uprn: '100000000002', display: `2 Example Street, Testville, ${PC}`, postcode: PC },
    ]);
  });

  it('parses the next-collection table', async () => {
    stubRct();
    const collections = await rhonddaCynonTafAdapter.getCollections({ uprn: '100000000001', display: '1 Example Street', postcode: PC });
    expect(collections.map(c => [c.bin_type, c.date, c.colour])).toEqual([
      ['general', '2030-01-09', 'black'],
      ['recycling', '2030-01-03', 'clear'],
      ['food', '2030-01-03', 'green'],
    ]);
  });
});
