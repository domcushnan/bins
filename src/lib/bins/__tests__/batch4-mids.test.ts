// Synthetic tests for the batch 4 "mids" adapters: Charnwood, Lancaster,
// Gloucester and Wealden. fetch is faked; nothing leaves the process.
// Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  charnwoodAdapter,
  parseRefuseModule,
  suggestionsToAddresses,
} from '../adapters/charnwood';
import {
  lancasterAdapter,
  lancasterPropertyId,
  parseLancasterCollections,
  parseLancasterProperties,
} from '../adapters/lancaster';
import {
  addressRowsToAddresses,
  gloucesterAdapter,
  nextDateToCollection,
} from '../adapters/gloucester';
import {
  propertiesToAddresses,
  wealdenAdapter,
  wealdenCollections,
} from '../adapters/wealden';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

// ── Charnwood ────────────────────────────────────────────────────────────────

const CHARNWOOD_HOME = `<html><div class="module refusecollectiondates">
<div class="header"><h3 class="title">Refuse Collection Dates</h3></div>
<div class="body"><ul class="refuse">
<li class=" first"><strong class="date">Tue 15th Dec</strong><a class="refuse" href="#">Refuse</a></li>
<li><strong class="date">Tue 22nd Dec</strong><a class="refuse" href="#">Refuse</a></li>
<li><strong class="date">Tue 22nd Dec</strong><a class="recycling foodwaste" href="#">Food waste</a></li>
<li class=" last"><strong class="date">Wed 30th Dec</strong><a class="recycling" href="#">Recycling</a></li>
</ul></div>
<div class="footer empty"></div></div></html>`;

describe('Charnwood', () => {
  it('maps autocomplete suggestions to addresses with bare UPRNs', () => {
    const out = suggestionsToAddresses(
      [
        { label: '1, Example Road, Exampletown', value: 'cbc100000001' },
        { label: '1, Example Road, Exampletown', value: 'cbc100000001' },
        { label: 'Flat 2, Example Road, Exampletown', value: 'cbc100000002' },
        { label: 'no value' },
      ],
      PC,
    );
    expect(out).toEqual([
      { uprn: '100000001', display: '1, Example Road, Exampletown', postcode: PC },
      { uprn: '100000002', display: 'Flat 2, Example Road, Exampletown', postcode: PC },
    ]);
  });

  it('parses the refuse module, dropping past dates', () => {
    const out = parseRefuseModule(CHARNWOOD_HOME, NOW);
    expect(out?.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'general'],
      ['2026-12-22', 'food'],
      ['2026-12-30', 'recycling'],
    ]);
  });

  it('returns null for a page without the module and [] for a no-route property', () => {
    expect(parseRefuseModule('<html>home</html>', NOW)).toBeNull();
    const noRoute = `<div class="module refusecollectiondates"><div class="body">
      <p class="no-results">You don't appear to be on a waste route.</p></div><div class="footer empty"></div></div>`;
    expect(parseRefuseModule(noRoute, NOW)).toEqual([]);
  });

  it('selects the property via the location cookie and reads the home page', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/location?')) {
        expect(new URL(url).searchParams.get('put')).toBe('cbc100000001');
        expect(init?.redirect).toBe('manual');
        return new Response(null, {
          status: 302,
          headers: { location: 'https://my.charnwood.gov.uk', 'set-cookie': 'my_location=v2%3Aabc; path=/' },
        });
      }
      expect((init?.headers as Record<string, string>).Cookie).toBe('my_location=v2%3Aabc');
      return new Response(CHARNWOOD_HOME, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await charnwoodAdapter.getCollections({ uprn: '100000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
  });

  it('looks up addresses and throws on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      expect(new URL(String(input)).searchParams.get('term')).toBe(PC);
      return json([{ label: '1, Example Road, Exampletown', value: 'cbc100000001' }]);
    }));
    expect(await charnwoodAdapter.lookupAddresses(' zz1  1zz ')).toHaveLength(1);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(charnwoodAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});

// ── Lancaster ────────────────────────────────────────────────────────────────

const LANCASTER_MENU = `<a href="https://lcc-wrp.whitespacews.com?Track=T1&amp;serviceID=A&amp;seq=1">View my collections</a>`;
const LANCASTER_FORM = `<form action="https://lcc-wrp.whitespacews.com/mop.php?serviceID=A&Track=T1&seq=2" method="post"></form>`;
const LANCASTER_LIST = `
<a class="app-subnav__link" href="mop.php?Track=T1&serviceID=A&seq=3&pIndex=1" aria-label="1, EXAMPLE ROAD, EXAMPLETOWN, LANCASHIRE, ..">1, EXAMPLE ROAD, EXAMPLETOWN, LANCASHIRE</a>
<a class="app-subnav__link" href="mop.php?Track=T1&serviceID=A&seq=3&pIndex=2" aria-label="2, EXAMPLE ROAD, EXAMPLETOWN, LANCASHIRE, ..">2, EXAMPLE ROAD, EXAMPLETOWN, LANCASHIRE</a>`;

function wrpBlock(date: string, name: string): string {
  return `<ul class="displayinlineblock"><li><img src="img/x.png"></li>
    <li><p class="colorblack">${date}</p></li><li><p class="colorblack">${name}</p></li></ul><hr>`;
}

const LANCASTER_SCHEDULE = `<section role="tabpanel" id="scheduled-collections">
<h2>Upcoming Collections</h2>
${wrpBlock('10/12/2026', 'Domestic Waste Collection Service')}
${wrpBlock('23/12/2026', 'Food Waste Collection Service')}
${wrpBlock('23/12/2026', 'Recycling Yellow Collection Service')}
${wrpBlock('23/12/2026', 'Recycling Red Collection Service')}
${wrpBlock('30/12/2026', 'Domestic Waste Collection Service')}
</section>`;

describe('Lancaster', () => {
  it('parses properties with hashed ids and tidy addresses', () => {
    const props = parseLancasterProperties(LANCASTER_LIST);
    expect(props.map(p => p.display)).toEqual(['1, Example Road, Exampletown', '2, Example Road, Exampletown']);
    expect(props[0].id).toBe(lancasterPropertyId('1, EXAMPLE ROAD, EXAMPLETOWN, LANCASHIRE'));
    expect(props[0].id).toMatch(/^lwrp-[0-9a-f]{16}$/);
  });

  it('parses upcoming collections, keeping both recycling streams', () => {
    const out = parseLancasterCollections(LANCASTER_SCHEDULE, NOW);
    expect(out?.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'food', 'unknown'],
      ['2026-12-23', 'recycling', 'yellow'],
      ['2026-12-23', 'recycling', 'red'],
      ['2026-12-30', 'general', 'unknown'],
    ]);
    expect(parseLancasterCollections('<html></html>', NOW)).toBeNull();
  });

  function stubPortal(listPage: string) {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') {
        expect(new URLSearchParams(String(init.body)).get('address_postcode')).toBe(PC);
        return new Response(listPage, { status: 200 });
      }
      if (url.includes('pIndex=2')) return new Response(LANCASTER_SCHEDULE, { status: 200 });
      if (url.includes('serviceID=A')) return new Response(LANCASTER_FORM, { status: 200 });
      return new Response(LANCASTER_MENU, { status: 200, headers: { 'set-cookie': 'PHPSESSID=s1; path=/' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('looks up addresses and collections through the portal flow', async () => {
    freezeTime();
    stubPortal(LANCASTER_LIST);
    const addresses = await lancasterAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    const out = await lancasterAdapter.getCollections(addresses[1]);
    expect(out).toHaveLength(4);
  });

  it('returns [] for "no properties found" but throws on an unexpected page', async () => {
    stubPortal('<p>No properties found that match those details</p>');
    expect(await lancasterAdapter.lookupAddresses(PC)).toEqual([]);
    stubPortal('<p>Something else</p>');
    await expect(lancasterAdapter.lookupAddresses(PC)).rejects.toThrow(/unexpected/);
  });
});

// ── Gloucester ───────────────────────────────────────────────────────────────

describe('Gloucester', () => {
  it('keeps the postcode\'s own LLPG rows and drops the placeholder row', () => {
    const out = addressRowsToAddresses(
      [
        { display: '1 Example Road, Exampletown, ZZ1 1ZZ', uprn: '100000001', postcode: 'ZZ1 1ZZ' },
        { display: '3 Example Road, Exampletown, ZZ9 9ZZ', uprn: '100000003', postcode: 'ZZ9 9ZZ' },
        { display: 'I cannot find the address in the list', uprn: '', postcode: '' },
      ],
      PC,
    );
    expect(out).toEqual([{ uprn: '100000001', display: '1 Example Road, Exampletown, ZZ1 1ZZ', postcode: PC }]);
  });

  it('turns a next-date row into a collection, dropping past dates', () => {
    const stream = { bin_type: 'general' as const, colour: 'black', label: 'Black bin' };
    expect(nextDateToCollection({ NextRefuse1DateISO: '2026-12-31' }, 'Refuse1', stream, 'Thursday Week 2', NOW))
      .toEqual({ bin_type: 'general', date: '2026-12-31', colour: 'black', frequency: 'fortnightly', notes: 'Black bin' });
    expect(nextDateToCollection({ NextRefuseSack1DateISO: '2026-12-21' }, 'Refuse_Sack1', stream, '', NOW)?.date)
      .toBe('2026-12-21');
    expect(nextDateToCollection({ NextRefuse1DateISO: '2026-12-01' }, 'Refuse1', stream, '', NOW)).toBeNull();
  });

  it('chains the container, workflow and next-date lookups', async () => {
    freezeTime();
    const rows = (r: Record<string, string>) => json({ integration: { transformed: { rows_data: { 0: r } } } });
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/authapi/isauthenticated') return json({ 'auth-session': 'sid1' });
      expect(url.searchParams.get('sid')).toBe('sid1');
      const values = JSON.parse(String(init?.body)).formValues['Section 1'];
      switch (url.searchParams.get('id')) {
        case '63f72ddc8ca25':
          expect(values.binUprn.value).toBe('100000001');
          return rows({ RefuseId: 'c-ref', RecyclingId: 'c-rec', FoodId: '', GardenId: '', RefuseSackId: '' });
        case '63f731d2b50d7':
          return rows({ Refuse_Schedule1: 'Thursday Week 2', Refuse1: 'wf-ref', Refuse_Schedule2: '', Refuse2: '' });
        case '63f89f73018c0':
          return rows({ Recycling_Schedule1: 'Thursday Weekly', Recycling1: 'wf-rec', Recycling_Schedule2: '', Recycling2: '' });
        case '63ca72c70c3b1':
          expect(values.Refuse1.value).toBe('wf-ref');
          return rows({ NextRefuse1Date: '31 Dec 2026', NextRefuse1DateISO: '2026-12-31' });
        case '63cfcf4756b5d':
          return rows({ NextRecycling1Date: '24 Dec 2026', NextRecycling1DateISO: '2026-12-24' });
        default:
          throw new Error(`unexpected lookup ${url.searchParams.get('id')}`);
      }
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await gloucesterAdapter.getCollections({ uprn: '100000001', display: 'x', postcode: PC });
    expect(out.map(c => [c.date, c.bin_type, c.frequency])).toEqual([
      ['2026-12-24', 'recycling', 'weekly'],
      ['2026-12-31', 'general', 'fortnightly'],
    ]);
  });

  it('throws when a lookup fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) =>
      String(input).includes('isauthenticated') ? json({ 'auth-session': 'sid1' }) : new Response('err', { status: 500 }),
    ));
    await expect(gloucesterAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });
});

// ── Wealden ──────────────────────────────────────────────────────────────────

describe('Wealden', () => {
  it('maps properties to addresses', () => {
    expect(propertiesToAddresses([{ uprn: '100000001', address: '1 Example Road,  Exampletown' }, { address: 'x' }], PC))
      .toEqual([{ uprn: '100000001', display: '1 Example Road, Exampletown', postcode: PC }]);
  });

  it('builds collections from next dates, dropping past and blank ones', () => {
    const out = wealdenCollections(
      {
        refuseCollectionDate: '2026-12-29T00:00:00',
        refuseScheduledWeekNo: '2',
        recyclingCollectionDate: '2026-12-10T00:00:00',
        recyclingCollectionCalendar: '',
        gardenCollectionDate: '',
        foodCollectionDate: '2026-12-18T00:00:00',
      },
      NOW,
    );
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-18', 'food'],
      ['2026-12-29', 'general'],
    ]);
  });

  it('posts the admin-ajax actions', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      const body = new URLSearchParams(String(init?.body));
      if (body.get('action') === 'wealden_get_properties_in_postcode') {
        expect(body.get('postcode')).toBe('ZZ11ZZ');
        return json({ status: 'success', properties: [{ uprn: '100000001', address: '1 Example Road' }] });
      }
      expect(body.get('uprn')).toBe('100000001');
      return json({ status: 'success', collection: { refuseCollectionDate: '2026-12-29T00:00:00' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const [addr] = await wealdenAdapter.lookupAddresses(PC);
    expect(await wealdenAdapter.getCollections(addr)).toHaveLength(1);
  });

  it('returns [] for an incomplete postcode and throws on errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ status: 'incomplete' })));
    expect(await wealdenAdapter.lookupAddresses('ZZ1')).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('0', { status: 400 })));
    await expect(wealdenAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 400/);
  });
});
