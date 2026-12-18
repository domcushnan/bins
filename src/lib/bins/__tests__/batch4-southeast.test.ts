// Synthetic tests for the batch 4 south-east adapters (Arun, Mid Sussex,
// Maidstone). fetch is faked; nothing leaves the process. Postcodes, UPRNs
// and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { arunAdapter, parseAddressSelect, parseCollectionsTable } from '../adapters/arun';
import {
  midSussexAdapter,
  midSussexPropertyId,
  parseCollections as parseMidSussexCollections,
  parseProperties as parseMidSussexProperties,
} from '../adapters/mid-sussex';
import {
  maidstoneAdapter,
  rowsFromLookup,
  rowsToAddresses,
  scheduleRowToCollections,
} from '../adapters/maidstone';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function useNow() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

// ── Arun ────────────────────────────────────────────────────────────────────

const ARUN_SELECT = `<form method="post" action="/when-are-my-bins-collected/select">
  <select class="govuk-select" id="address" name="address">
    <option value="" selected>Select an address</option>
    <option value="900000001">1 Example Road, Sampletown</option>
    <option value="900000002">2 Example Road, Sampletown</option>
  </select></form>`;

const ARUN_TABLE = `<table class="govuk-table"><caption>Next collection dates</caption>
  <thead><tr><th>Type of collection</th><th>Date of next collection</th></tr></thead>
  <tbody class="govuk-table__body">
    <tr class="govuk-table__row"><th scope="row" class="govuk-table__header">Food waste collection</th><td class="govuk-table__cell">23/12/2026</td></tr>
    <tr class="govuk-table__row"><th scope="row" class="govuk-table__header">Recycling collection</th><td class="govuk-table__cell">23/12/2026</td></tr>
    <tr class="govuk-table__row"><th scope="row" class="govuk-table__header">Rubbish collection</th><td class="govuk-table__cell">30/12/2026</td></tr>
    <tr class="govuk-table__row"><th scope="row" class="govuk-table__header">Garden waste collection</th><td class="govuk-table__cell">01/12/2026</td></tr>
  </tbody></table>`;

describe('Arun parsing', () => {
  it('reads address options, skipping the placeholder', () => {
    const out = parseAddressSelect(ARUN_SELECT, PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, Sampletown', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Sampletown', postcode: PC },
    ]);
  });

  it('throws when the address list is missing', () => {
    expect(() => parseAddressSelect('<html></html>', PC)).toThrow();
  });

  it('keeps upcoming rows only and maps types', () => {
    const out = parseCollectionsTable(ARUN_TABLE, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-23', 'food'],
      ['2026-12-23', 'recycling'],
      ['2026-12-30', 'general'],
    ]);
  });

  it('throws on a page without the table', () => {
    expect(() => parseCollectionsTable('<main>Sorry</main>', NOW)).toThrow();
  });
});

describe('arunAdapter', () => {
  function stubArun(opts: { badPostcode?: boolean } = {}) {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url.pathname.endsWith('/postcode')) {
        expect(new URLSearchParams(String(init?.body)).get('postcode')).toBe(PC);
        if (opts.badPostcode) {
          return new Response('<div class="govuk-error-summary">Enter a valid postcode</div>', { status: 200 });
        }
        return new Response(null, { status: 302, headers: { location: '/when-are-my-bins-collected/select' } });
      }
      if (method === 'POST' && url.pathname.endsWith('/select')) {
        expect(new URLSearchParams(String(init?.body)).get('address')).toBe('900000002');
        return new Response(null, { status: 302, headers: { location: '/when-are-my-bins-collected/collections' } });
      }
      if (url.pathname.endsWith('/select')) return new Response(ARUN_SELECT, { status: 200 });
      if (url.pathname.endsWith('/collections')) return new Response(ARUN_TABLE, { status: 200 });
      return new Response('<p>Start now</p>', { status: 200, headers: { 'set-cookie': 'cleansing-services=abc; path=/' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('looks up addresses', async () => {
    stubArun();
    const out = await arunAdapter.lookupAddresses('zz1  1zz');
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
  });

  it('returns [] for a postcode the service does not know', async () => {
    stubArun({ badPostcode: true });
    expect(await arunAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('gets collections for an address', async () => {
    useNow();
    const fetchMock = stubArun();
    const out = await arunAdapter.getCollections({ uprn: '900000002', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
    const cookieSent = fetchMock.mock.calls.some(([, init]) =>
      String((init?.headers as Record<string, string> | undefined)?.Cookie ?? '').includes('cleansing-services=abc'));
    expect(cookieSent).toBe(true);
  });

  it('throws on an HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(arunAdapter.lookupAddresses(PC)).rejects.toThrow(/503/);
  });
});

// ── Mid Sussex ──────────────────────────────────────────────────────────────

const MS_MENU = `<a href="https://waste.services.midsussex.gov.uk?Track=T1&amp;serviceID=A&amp;seq=1">View my collections</a>
  <a href="https://waste.services.midsussex.gov.uk?Track=T1&amp;serviceID=B&amp;seq=1">View request history</a>`;
const MS_FORM = `<form action="https://waste.services.midsussex.gov.uk/mop.php?serviceID=A&Track=T1&seq=2" method="post">
  <input name="address_postcode"></form>`;
const MS_LIST = `<div id="choose-address">
  <a class="app-subnav__link" href="mop.php?Track=T1&serviceID=A&seq=3&pIndex=1">1, EXAMPLE ROAD, SAMPLETOWN, SAMPLETOWN, WEST SUSSEX</a>
  <a class="app-subnav__link" href="mop.php?Track=T1&serviceID=A&seq=3&pIndex=2">2, EXAMPLE ROAD, SAMPLETOWN, SAMPLETOWN, WEST SUSSEX</a></div>`;
const MS_NONE = '<div id="choose-address"><p>No properties found that match those details</p></div>';
const msBlock = (d: string, s: string) =>
  `<ul><li><img src="img/x.png"></li><li><p class="c">${d}</p></li><li><p class="c">${s}</p></li></ul><hr>`;
const MS_SCHEDULE = `<section role="tabpanel" id="scheduled-collections">
  <h2>Your bin collection dates</h2>
  ${msBlock('11/12/2026', 'Domestic Refuse Waste Collection Service')}
  ${msBlock('18/12/2026', 'Domestic Food Waste Service')}
  ${msBlock('18/12/2026', 'Domestic Recycling Waste Collection Service')}
  ${msBlock('24/12/2026', 'Domestic Refuse Waste Collection Service')}
  ${msBlock('02/01/2027', 'Garden Waste Collection Service')}
</section>`;

describe('Mid Sussex parsing', () => {
  it('reads property links with stable ids and tidy addresses', () => {
    const out = parseMidSussexProperties(MS_LIST);
    expect(out).toHaveLength(2);
    expect(out[0].display).toBe('1, Example Road, Sampletown');
    expect(out[0].id).toBe(midSussexPropertyId('1, EXAMPLE ROAD, SAMPLETOWN, SAMPLETOWN, WEST SUSSEX'));
    expect(out[0].id).not.toBe(out[1].id);
    expect(out[1].href).toContain('pIndex=2');
  });

  it('keeps today onwards and maps services', () => {
    const out = parseMidSussexCollections(MS_SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'food', 'unknown'],
      ['2026-12-18', 'recycling', 'blue'],
      ['2026-12-24', 'general', 'unknown'],
      ['2027-01-02', 'garden', 'brown'],
    ]);
  });

  it('throws when the schedule panel is missing', () => {
    expect(() => parseMidSussexCollections('<html></html>', NOW)).toThrow();
  });
});

describe('midSussexAdapter', () => {
  function stubPortal(list = MS_LIST) {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') {
        expect(new URLSearchParams(String(init.body)).get('address_postcode')).toBe(PC);
        return new Response(list, { status: 200 });
      }
      if (url.includes('pIndex=2')) return new Response(MS_SCHEDULE, { status: 200 });
      if (url.includes('serviceID=A')) return new Response(MS_FORM, { status: 200 });
      return new Response(MS_MENU, { status: 200, headers: { 'set-cookie': 'PHPSESSID=s1; path=/' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('looks up addresses with hashed ids', async () => {
    stubPortal();
    const out = await midSussexAdapter.lookupAddresses(PC);
    expect(out).toHaveLength(2);
    expect(out[0].uprn).toMatch(/^ms-[0-9a-f]{16}$/);
  });

  it('returns [] when the portal finds no properties', async () => {
    stubPortal(MS_NONE);
    expect(await midSussexAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('gets collections by replaying the search', async () => {
    useNow();
    stubPortal();
    const [, second] = await midSussexAdapter.lookupAddresses(PC);
    const out = await midSussexAdapter.getCollections(second);
    expect(out.map(c => c.bin_type)).toEqual(['food', 'recycling', 'general', 'garden']);
  });

  it('throws on an unexpected search page', async () => {
    stubPortal('<html>Service unavailable</html>');
    await expect(midSussexAdapter.lookupAddresses(PC)).rejects.toThrow(/unexpected/);
  });
});

// ── Maidstone ───────────────────────────────────────────────────────────────

const lookupBody = (rows: Record<string, unknown>) =>
  JSON.stringify({ integration: { transformed: { error: null, rows_data: rows } } });

const MD_ADDRESSES = {
  '900000001': { display: '1 Example Road, Sampletown, ZZ1 1ZZ', name: '900000001', usrn: '1' },
  '900000002': { display: '2 Example Road, Sampletown, ZZ1 1ZZ', name: '900000002', usrn: '1' },
};

const MD_SCHEDULE_ROW = {
  DomesticResidual_Active: 'Y',
  DomesticResidual_AuthorityDescription: 'Black Bin (Refuse)',
  DomesticResidual_Colour: 'Black',
  DomesticResidual_Frequency: '14',
  DomesticResidual_NextCollectionDateMM: '29/12/2026',
  DomesticRecycling_Active: 'Y',
  DomesticRecycling_AuthorityDescription: 'Green Bin (Recycling)',
  DomesticRecycling_Colour: 'Green',
  DomesticRecycling_Frequency: '0',
  DomesticRecycling_NextCollectionDateMM: '05/01/2027',
  DomesticFood_Active: 'Y',
  DomesticFood_Colour: 'Black/Orange',
  DomesticFood_Frequency: '7',
  DomesticFood_NextCollectionDateMM: '17/12/2026',
  GardenWaste_Active: 'N',
  GardenWaste_NextCollectionDateMM: '30/12/2026',
  ClinicalWaste_Active: 'Y',
  ClinicalWaste_NextCollectionDateMM: '22/12/2026',
};

describe('Maidstone parsing', () => {
  it('reads address rows and skips the fallback row', () => {
    const rows = rowsFromLookup(lookupBody({ ...MD_ADDRESSES, 0: { display: 'I cannot find my address', name: '0' } }));
    const out = rowsToAddresses(rows, PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, Sampletown', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Sampletown', postcode: PC },
    ]);
  });

  it('throws on a non-JSON lookup response', () => {
    expect(() => rowsFromLookup('<html>oops</html>')).toThrow();
  });

  it('keeps active scheduled streams from today, with colour and frequency', () => {
    const out = scheduleRowToCollections(MD_SCHEDULE_ROW, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-29', 'general', 'black', 'fortnightly'],
      ['2027-01-05', 'recycling', 'green', 'unknown'],
    ]);
  });
});

describe('maidstoneAdapter', () => {
  function stubAchieve(collectable = 'Y') {
    const lookups: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/authapi/isauthenticated') {
        return new Response(JSON.stringify({ 'auth-session': 'sid123' }), { status: 200 });
      }
      expect(url.searchParams.get('sid')).toBe('sid123');
      const id = url.searchParams.get('id') ?? '';
      lookups.push(id);
      const body = JSON.parse(String(init?.body));
      if (id === '5a0032c96c6cf') {
        expect(body.formValues.Lookup.postcode.value).toBe(PC);
        return new Response(lookupBody(MD_ADDRESSES), { status: 200 });
      }
      expect(body.formValues.Lookup.AddressUPRN.value).toBe('900000002');
      if (id === '6548f74b2ca41') return new Response(lookupBody({ 0: { IsCollectable: collectable } }), { status: 200 });
      if (id === '654b7b6478deb') return new Response(lookupBody({ 0: MD_SCHEDULE_ROW }), { status: 200 });
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return lookups;
  }

  it('looks up addresses', async () => {
    stubAchieve();
    const out = await maidstoneAdapter.lookupAddresses(PC);
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);
  });

  it('gets collections', async () => {
    useNow();
    const lookups = stubAchieve();
    const out = await maidstoneAdapter.getCollections({ uprn: '900000002', display: 'x', postcode: PC });
    expect(out).toHaveLength(2);
    expect(lookups).toEqual(['6548f74b2ca41', '654b7b6478deb']);
  });

  it('returns [] for a property the contractor does not collect from', async () => {
    const lookups = stubAchieve('N');
    expect(await maidstoneAdapter.getCollections({ uprn: '900000002', display: 'x', postcode: PC })).toEqual([]);
    expect(lookups).toEqual(['6548f74b2ca41']);
  });

  it('throws when the session cannot be opened', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('err', { status: 500 })));
    await expect(maidstoneAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});
