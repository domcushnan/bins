// Synthetic tests for East Suffolk, West Suffolk, Breckland and Thanet.
// fetch is stubbed; nothing leaves the process. Postcodes, UPRNs and
// addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eastSuffolkAdapter, eastSuffolkAddresses, eastSuffolkCollections } from '../adapters/east-suffolk';
import { westSuffolkAdapter, westSuffolkAddresses, westSuffolkCollections } from '../adapters/west-suffolk';
import { brecklandAdapter, brecklandAddresses, brecklandCollections } from '../adapters/breckland';
import { thanetAdapter, thanetAddresses, thanetCollections } from '../adapters/thanet';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

// ── East Suffolk ────────────────────────────────────────────────────────────

describe('East Suffolk', () => {
  const ADDRESS_ROWS = {
    0: { display: '1 Example Road , Testtown', uprn: '900000001', alt_postcode: PC },
    1: { display: '2 Example Road , Testtown', uprn: '900000002', alt_postcode: PC },
    2: { display: '', uprn: '900000003' },
  };
  const JOB_ROWS = {
    0: { CollectionType: 'Empty Bin RESIDUAL 240L', CollectionTypeDescriptive: '⬛ General waste', CollectionDate: '2026-12-10T00:00:00' },
    1: { CollectionType: 'Empty Bin RESIDUAL 240L', CollectionTypeDescriptive: '⬛ General waste', CollectionDate: '2026-12-22T00:00:00' },
    2: { CollectionType: 'Empty Bin FOOD 23L', CollectionTypeDescriptive: '⬜ Food waste (outdoor caddy)', CollectionDate: '2026-12-22T00:00:00' },
    3: { CollectionType: 'Empty Bin PAPER/CARD 240L', CollectionTypeDescriptive: '🟩 Paper and cardboard (green lid)', CollectionDate: '2026-12-29T00:00:00' },
    4: { CollectionType: 'Empty Bin PLASTIC/METAL/CARTONS/GLASS 240L', CollectionTypeDescriptive: '🟦 Container recycling (blue lid)', CollectionDate: '2026-12-29T00:00:00' },
    5: { CollectionType: 'Empty Bin Garden 240L', CollectionTypeDescriptive: '🟫 Garden waste', CollectionDate: '2027-01-05T00:00:00' },
  };

  it('maps address rows and tidies the display', () => {
    const out = eastSuffolkAddresses(Object.values(ADDRESS_ROWS), PC);
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000002', display: '2 Example Road, Testtown', postcode: PC },
    ]);
  });

  it('keeps upcoming jobs, keeps both recycling bins on one day, strips emoji', () => {
    const out = eastSuffolkCollections(Object.values(JOB_ROWS), NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'general', 'black'],
      ['2026-12-22', 'food', 'unknown'],
      ['2026-12-29', 'recycling', 'green'],
      ['2026-12-29', 'recycling', 'blue'],
      ['2027-01-05', 'garden', 'brown'],
    ]);
    expect(out[0].notes).toBe('General waste');
  });

  function stub(opts: { lookupStatus?: number } = {}) {
    const bodies: Array<{ id: string; body: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/authapi/isauthenticated') return json({ 'auth-session': 'sid123' });
      const id = url.searchParams.get('id') ?? '';
      expect(url.searchParams.get('sid')).toBe('sid123');
      bodies.push({ id, body: JSON.parse(String(init?.body)) });
      if (opts.lookupStatus) return new Response('denied', { status: opts.lookupStatus });
      if (id === '60647bd7e6892') return json({ integration: { transformed: { rows_data: ADDRESS_ROWS } } });
      if (id === '59e73f8bd860c') return json({ integration: { transformed: { rows_data: { 0: { AuthenticateResponse: 'tok' } } } } });
      if (id === '68f900a32e7a4') return json({ integration: { transformed: { rows_data: JOB_ROWS } } });
      return new Response('nope', { status: 404 });
    }));
    return bodies;
  }

  it('looks up addresses through the form lookup', async () => {
    const bodies = stub();
    const out = await eastSuffolkAdapter.lookupAddresses('zz1  1zz');
    expect(out).toHaveLength(2);
    expect(bodies[0].body).toMatchObject({ formValues: { 'Section 1': { alt_postcode_search: { value: PC } } } });
  });

  it('fetches a token then the schedule', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const bodies = stub();
    const out = await eastSuffolkAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(5);
    const sched = bodies.find((b) => b.id === '68f900a32e7a4')!.body as { formValues: { Details: Record<string, { value: string }> } };
    expect(sched.formValues.Details.finalUPRN.value).toBe('900000001');
    expect(sched.formValues.Details.AuthenticateResponse.value).toBe('tok');
    expect(sched.formValues.Details.date_from.value).toBe('2026-12-18');
  });

  it('rejects when the address lookup is refused', async () => {
    stub({ lookupStatus: 403 });
    await expect(eastSuffolkAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});

// ── West Suffolk ────────────────────────────────────────────────────────────

describe('West Suffolk', () => {
  const SEARCH = {
    columns: ['UniqueId', 'Parent', 'DisplayName', 'Type', 'X', 'Y', 'Rank', 'Name', 'Zoom'],
    data: [
      ['900000011', '1', '1 Example Road, Testtown, <b>ZZ1 1ZZ</b>', 'Property', '0', '0', '90%', 'x', '1'],
      ['900000012', '1', '2 Example Road, Testtown, <b>ZZ1 1ZZ</b>', 'Property', '0', '0', '90%', 'x', '1'],
      ['900000013', '1', '3 Other Lane, Testtown, ZZ1 1ZY', 'Property', '0', '0', '40%', 'x', '1'],
    ],
  };
  const PAGE =
    '<html><h4>Bin collection days</h4><p>Your next bin collection days are:</p>' +
    '<div class="atPanelData"><strong>Food Bins:</strong> Wednesday 23rd December <br\n />' +
    '<strong>Black  Bins:</strong> Wednesday 23rd December <br\n />' +
    '<strong>Blue   Bins:</strong> Saturday 2nd January <br\n />' +
    '<strong>Brown    Bins:</strong> Monday 14th December <br\n />' +
    '<strong>Green     Bins:</strong> Thursday 14th January\n </div><div class="atPanelData">other</div></html>';

  it('keeps only rows in the postcode and drops the postcode from the display', () => {
    expect(westSuffolkAddresses(SEARCH, PC)).toEqual([
      { uprn: '900000011', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000012', display: '2 Example Road, Testtown', postcode: PC },
    ]);
  });

  it('parses the bin panel, dropping past dates', () => {
    const out = westSuffolkCollections(PAGE, NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'food', 'unknown'],
      ['2026-12-23', 'general', 'black'],
      ['2027-01-02', 'recycling', 'blue'],
      ['2027-01-14', 'recycling', 'green'],
    ]);
  });

  it('returns no collections when the panel has no dates', () => {
    const html = '<h4>Bin collection days</h4><div class="atPanelData">Please call us.</div>';
    expect(westSuffolkCollections(html, NOW)).toEqual([]);
  });

  it('looks up addresses, and an empty body means none', async () => {
    let body = JSON.stringify(SEARCH);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200 })));
    expect(await westSuffolkAdapter.lookupAddresses(PC)).toHaveLength(2);
    body = '';
    expect(await westSuffolkAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('selects the property then reads the page with its cookies', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const seen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('action=SetAddress')) {
        expect(url).toContain('UniqueId=900000011');
        return new Response(null, {
          status: 302,
          headers: [['location', '/MyWestSuffolk.aspx'], ['set-cookie', 'ASP.NET_SessionId=abc; path=/'], ['set-cookie', 'atLocation=xyz; path=/']],
        });
      }
      seen.push(String((init?.headers as Record<string, string>)?.Cookie));
      return new Response(PAGE, { status: 200 });
    }));
    const out = await westSuffolkAdapter.getCollections({ uprn: '900000011', display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
    expect(seen[0]).toContain('ASP.NET_SessionId=abc');
    expect(seen[0]).toContain('atLocation=xyz');
  });

  it('rejects when the address search is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })));
    await expect(westSuffolkAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});

// ── Breckland ───────────────────────────────────────────────────────────────

describe('Breckland', () => {
  const SITES = [
    { uprn: '900000021', number: '1', name: '', prefix: '', address1: 'EXAMPLE ROAD', address2: '', town: 'TESTTOWN', postcode: PC },
    { uprn: '900000022', number: '', name: 'ROSE COTTAGE', prefix: '', address1: 'EXAMPLE ROAD', address2: '', town: 'TESTTOWN', postcode: PC },
    { uprn: 'bad', address1: 'X' },
  ];
  const ROWS = [
    { collectiontype: 'Refuse Collection Service', nextcollection: '10/12/2026 00:00:00' },
    { collectiontype: 'Refuse Collection Service', nextcollection: '22/12/2026 00:00:00' },
    { collectiontype: 'Food Waste Collection Service', nextcollection: '22/12/2026 00:00:00' },
    { collectiontype: 'Recycling Collection Service', nextcollection: '05/01/2027 00:00:00' },
    { collectiontype: 'Garden Waste Collection Service', nextcollection: '05/01/2027 00:00:00' },
  ];

  it('builds addresses from site rows', () => {
    expect(brecklandAddresses(SITES, PC)).toEqual([
      { uprn: '900000021', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000022', display: 'Rose Cottage, Example Road, Testtown', postcode: PC },
    ]);
  });

  it('keeps upcoming collections', () => {
    expect(brecklandCollections(ROWS, NOW).map((c) => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'general'],
      ['2026-12-22', 'food'],
      ['2027-01-05', 'recycling'],
      ['2027-01-05', 'garden'],
    ]);
  });

  function stub(collections: unknown, status = 200) {
    const methods: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: string | URL, init?: RequestInit) => {
      const req = JSON.parse(String(init?.body)) as { method: string; params: Record<string, string> };
      methods.push(req.method);
      expect(req.params.environment).toBe('live');
      if (status !== 200) return new Response('denied', { status });
      if (req.method.endsWith('GetSiteIDsByPostcode')) return json({ jsonrpc: '2.0', result: SITES });
      return json({ jsonrpc: '2.0', result: collections });
    }));
    return methods;
  }

  it('runs both RPC methods', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const methods = stub(ROWS);
    expect(await brecklandAdapter.lookupAddresses(PC)).toHaveLength(2);
    expect(await brecklandAdapter.getCollections({ uprn: '900000021', display: 'x', postcode: PC })).toHaveLength(4);
    expect(methods).toEqual([
      'Breckland.Whitespace.JointWasteAPI.GetSiteIDsByPostcode',
      'Breckland.Whitespace.JointWasteAPI.GetBinCollectionsByUprn',
    ]);
  });

  it('treats a no-rounds reply as empty but an RPC error as failure', async () => {
    stub({ success: false, response: { statusCode: 200, body: '<xml/>' } });
    expect(await brecklandAdapter.getCollections({ uprn: '900000021', display: 'x', postcode: PC })).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => json({ jsonrpc: '2.0', error: { message: 'boom' } })));
    await expect(brecklandAdapter.getCollections({ uprn: '900000021', display: 'x', postcode: PC })).rejects.toThrow();
  });

  it('rejects when the address lookup is refused', async () => {
    stub(ROWS, 403);
    await expect(brecklandAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});

// ── Thanet ──────────────────────────────────────────────────────────────────

describe('Thanet', () => {
  const ADDRS = {
    '900000031': '1, EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ',
    '900000032': 'FLAT 2, 3 EXAMPLE ROAD, TESTTOWN, ZZ1 1ZZ',
  };
  const ROWS = [
    { name: 'Refuse - 180L', type: 'Refuse', nextDate: '30/12/2026 at 6:00am' },
    { name: 'Food Waste', type: 'Food', nextDate: '23/12/2026 at 6:00am' },
    { name: 'Paper & Card - Redbag', type: 'RedRecycling', nextDate: '23/12/2026 at 12:00am' },
    { name: 'Mixed Recycling - 240L', type: 'BlueRecycling', nextDate: '23/12/2026 at 6:00am' },
    { name: 'Garden', type: 'Garden', nextDate: '01/12/2026 at 6:00am' },
  ];

  it('maps the address object', () => {
    expect(thanetAddresses(ADDRS, PC)).toEqual([
      { uprn: '900000031', display: '1 Example Road, Testtown', postcode: PC },
      { uprn: '900000032', display: 'Flat 2, 3 Example Road, Testtown', postcode: PC },
    ]);
    expect(thanetAddresses([], PC)).toEqual([]);
  });

  it('keeps each service next date, dropping past ones', () => {
    const out = thanetCollections(ROWS, NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-23', 'food', 'unknown'],
      ['2026-12-23', 'recycling', 'red'],
      ['2026-12-23', 'recycling', 'blue'],
      ['2026-12-30', 'general', 'black'],
    ]);
  });

  it('looks up addresses and collections', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.searchParams.get('searchAddress')) {
        expect(url.searchParams.get('searchAddress')).toBe(PC);
        return new Response(JSON.stringify(ADDRS), { status: 200, headers: { 'content-type': 'text/html' } });
      }
      if (url.searchParams.get('pAddress') === '900000031') return new Response(JSON.stringify(ROWS), { status: 200 });
      return new Response('No Results Found', { status: 200 });
    }));
    expect(await thanetAdapter.lookupAddresses('zz11zz '.replace('11', '1 1'))).toHaveLength(2);
    expect(await thanetAdapter.getCollections({ uprn: '900000031', display: 'x', postcode: PC })).toHaveLength(4);
    expect(await thanetAdapter.getCollections({ uprn: '900000032', display: 'x', postcode: PC })).toEqual([]);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<title>Attention Required! | Cloudflare</title>', { status: 403 })));
    await expect(thanetAdapter.lookupAddresses(PC)).rejects.toThrow();
  });
});
