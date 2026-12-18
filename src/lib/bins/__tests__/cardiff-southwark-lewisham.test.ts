// Synthetic tests for the Cardiff, Southwark and Lewisham adapters. fetch is
// faked; nothing leaves the process. Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cardiffAdapter,
  gazetteerToAddresses,
  parseJwtResponse,
  weeksToCollections,
} from '../adapters/cardiff';
import {
  hasCouncilError,
  parseJsonp,
  parseSchedule,
  rowsToAddresses as southwarkRows,
  southwarkAdapter,
} from '../adapters/southwark';
import {
  lewishamAdapter,
  parseRounds,
  roundsToCollections,
  rowsToAddresses as lewishamRows,
} from '../adapters/lewisham';

const PC = 'ZZ1 1ZZ';
// Thursday 17 December 2026, morning in London.
const NOW = new Date('2026-12-17T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function freezeClock() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

// ── Cardiff ──────────────────────────────────────────────────────────────────

const GAZETTEER = {
  name: 'LocationSearch',
  columns: ['UniqueId', 'Parent', 'DisplayName', 'Type', 'X', 'Y', 'Rank', 'Name', 'Zoom'],
  data: [
    ['900000000001', '1', '1 Example Street, Testville, <a>ZZ1 1ZZ</a>', 'ENG', '0', '0', '100%', '1 Example Street, Testville, ZZ1 1ZZ', '100'],
    ['900000000002', '1', '2 Example Street, Testville, <a>ZZ1 1ZZ</a>', 'ENG', '0', '0', '100%', '2 Example Street, Testville, ZZ1 1ZZ', '100'],
    ['900000000003', '1', '3 Other Road, Testville, <a>ZZ9 9ZZ</a>', 'ENG', '0', '0', '50%', '3 Other Road, Testville, ZZ9 9ZZ', '100'],
  ],
  total: 3,
};

const JWT_XML =
  '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
  '<soap:Body><GetJWTResponse xmlns="http://tempuri.org/"><GetJWTResult>' +
  '{"access_token":"test-token-abcdefghijklmnopqrstuvwxyz","expires_in":1800}' +
  '</GetJWTResult></GetJWTResponse></soap:Body></soap:Envelope>';

const WEEKS = [
  { week: 0, date: '2026-12-10T00:00:00', day: 'Thursday', bins: [{ binId: '140 Residual Bin', type: 'General' }] },
  {
    week: 1, date: '2026-12-18T00:00:00', day: 'Friday', bins: [
      { binId: '25 Food Caddy', type: 'Food' },
      { binId: 'BlueRedSack', type: 'Recycling' },
      { binId: '240 Red Recycling Bin', type: 'Plastic and cans' },
      { binId: '240 Blue Recycling Bin', type: 'Paper and cardboard' },
    ],
  },
  {
    week: 2, date: '2026-12-25T00:00:00', day: 'Friday', bins: [
      { binId: '25 Food Caddy', type: 'Food' },
      { binId: '140 Residual Bin', type: 'General' },
      { binId: 'Glass Caddy', type: 'Glass' },
      { binId: '240 Green Bin', type: 'Garden' },
    ],
  },
];

describe('Cardiff parsing', () => {
  it('reads gazetteer rows by column name and keeps the searched postcode only', () => {
    const out = gazetteerToAddresses(GAZETTEER, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000000001', '900000000002']);
    expect(out[0].display).toBe('1 Example Street, Testville, ZZ1 1ZZ');
  });

  it('pulls the token out of the SOAP reply', () => {
    expect(parseJwtResponse(JWT_XML)).toBe('test-token-abcdefghijklmnopqrstuvwxyz');
    expect(() => parseJwtResponse('<soap:Envelope />')).toThrow(/no token/);
  });

  it('drops past weeks, maps bins and marks weekly streams', () => {
    const out = weeksToCollections(WEEKS, NOW);
    expect(out.every(c => c.date >= '2026-12-17')).toBe(true);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'food', 'brown'],
      ['2026-12-18', 'recycling', 'blue'],
      ['2026-12-18', 'recycling', 'red'],
      ['2026-12-18', 'recycling', 'blue'],
      ['2026-12-25', 'food', 'brown'],
      ['2026-12-25', 'general', 'black'],
      ['2026-12-25', 'glass', 'unknown'],
      ['2026-12-25', 'garden', 'green'],
    ]);
    expect(out.find(c => c.bin_type === 'food')?.frequency).toBe('weekly');
    expect(out.find(c => c.bin_type === 'general')?.frequency).toBe('unknown');
  });
});

describe('cardiffAdapter', () => {
  it('looks up addresses', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(GAZETTEER), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await cardiffAdapter.lookupAddresses('zz11zz');
    expect(out).toHaveLength(2);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.hostname).toBe('ishare.cardiff.gov.uk');
    expect(url.searchParams.get('location')).toBe('ZZ11ZZ');
  });

  it('treats an empty gazetteer reply as no addresses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })));
    await expect(cardiffAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('gets a token, then the schedule with the bearer header', async () => {
    freezeClock();
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('GetJWT')) return new Response(JWT_XML, { status: 200 });
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer test-token-abcdefghijklmnopqrstuvwxyz');
      expect(JSON.parse(String(init?.body))).toEqual({ systemReference: 'web', language: 'eng', uprn: 900000000001 });
      return new Response(JSON.stringify({ language: 'eng', collectionWeeks: WEEKS }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await cardiffAdapter.getCollections({ uprn: '900000000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(8);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns nothing on 204 and throws when the token service fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) =>
      String(input).includes('GetJWT') ? new Response(JWT_XML, { status: 200 }) : new Response(null, { status: 204 })));
    await expect(cardiffAdapter.getCollections({ uprn: '900000000001', display: 'x', postcode: PC })).resolves.toEqual([]);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })));
    await expect(cardiffAdapter.getCollections({ uprn: '900000000001', display: 'x', postcode: PC })).rejects.toThrow(/token/);
  });
});

// ── Southwark ────────────────────────────────────────────────────────────────

const LLPG_ROWS = [
  { Uprn: '900000000011', AddressLine1: 'FLAT 1, 10 EXAMPLE ROAD', AddressLine2: 'LONDON', PostalCode: PC },
  { Uprn: '900000000012', AddressLine1: '12 EXAMPLE ROAD', AddressLine2: 'LONDON', PostalCode: PC },
];

function binBlock(id: string, title: string, schedule: string, alt: string, last: string, next: string) {
  return `
  <div class="binProduct marginBottom foundation" aria-labelledby="${id}">
    <p class="h3 hide-for-sr"><span class="rs_skip">${title}</span></p>
    <p class="h4 hide-for-sr"><span class="rs_skip">${schedule}</span></p>
    <img src="/graphics/x.png" alt="${alt}" class="fullWidth">
    <p class="h3 hide-for-medium-down noMargin" id="${id}">${title}</p>
    <p class="h4 hide-for-medium-down">${schedule}</p>
    <p class="noMargin">Last collection: ${last}</p>
    <p class="noMargin">Next collection: ${next}</p>
  </div>`;
}

const SCHEDULE_PAGE = `<html><main><article><h1>Refuse and recycling schedules</h1><section>
${binBlock('domesticFoodCollectionTitle', 'Food Waste Collection', 'Every Tuesday', 'Food waste bin', 'Tue, 15 December 2026', 'Tue, 22 December 2026')}
${binBlock('recyclingCollectionTitle', 'Recycling Collection', 'Every Tuesday fortnightly', 'Blue Recycling Bin', 'Tue, 08 December 2026', 'Tue, 22 December 2026')}
${binBlock('refuseCollectionTitle', 'Refuse Collection', 'Every Tuesday fortnightly', 'Green Refuse Bin', 'Tue, 01 December 2026', 'Tue, 15 December 2026')}
${binBlock('dgwCollectionTitle', 'Domestic Garden Waste Collection', 'Every Tuesday', 'Brown wheelie bin', 'Tue, 15 December 2026', 'Tue, 22 December 2026')}
</section></article></main></html>`;

const ERROR_PAGE = `<html><main><article><h1>Refuse and recycling schedules</h1>
<div class="errorMessage">An error has occurred whilst trying to get the collection schedules, please retry later.</div>
</article></main></html>`;

describe('Southwark parsing', () => {
  it('unwraps JSONP and builds addresses', () => {
    const rows = parseJsonp(`binsLookup(${JSON.stringify(LLPG_ROWS)});`);
    const out = southwarkRows(rows, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000000011', '900000000012']);
    expect(out[1].display).toBe('12 Example Road, London');
    expect(parseJsonp('binsLookup(null)')).toEqual([]);
  });

  it('reads one collection per bin block and drops past dates', () => {
    const out = parseSchedule(SCHEDULE_PAGE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-22', 'food', 'unknown', 'weekly'],
      ['2026-12-22', 'recycling', 'blue', 'fortnightly'],
      ['2026-12-22', 'garden', 'brown', 'weekly'],
    ]);
  });

  it('recognises the council error page', () => {
    expect(hasCouncilError(ERROR_PAGE)).toBe(true);
    expect(hasCouncilError(SCHEDULE_PAGE)).toBe(false);
  });
});

describe('southwarkAdapter', () => {
  it('asks for residential addresses', async () => {
    const fetchMock = vi.fn(async () => new Response(`binsLookup(${JSON.stringify(LLPG_ROWS)})`, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await southwarkAdapter.lookupAddresses('zz11zz');
    expect(out).toHaveLength(2);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe('/llpg/lookup');
    expect(url.searchParams.get('classification')).toBe('R');
    expect(url.searchParams.get('postcode')).toBe(PC);
  });

  it('fetches the schedule page by UPRN', async () => {
    freezeClock();
    const fetchMock = vi.fn(async () => new Response(SCHEDULE_PAGE, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await southwarkAdapter.getCollections({ uprn: '900000000012', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://services.southwark.gov.uk/bins/lookup/900000000012');
  });

  it('throws on the council error page instead of returning an empty schedule', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(ERROR_PAGE, { status: 200 })));
    await expect(southwarkAdapter.getCollections({ uprn: '900000000012', display: 'x', postcode: PC }))
      .rejects.toThrow(/could not load/);
  });
});

// ── Lewisham ─────────────────────────────────────────────────────────────────

const ROUNDS_FORTNIGHTLY =
  '<h2>When your bins are collected:</h2><strong>Food waste</strong> is collected <span class="RoundsTransform">WEEKLY</span> on\n Monday.\n<br><br>' +
  '<strong>Recycling</strong> is collected <span class="RoundsTransform">WEEKLY</span> on\n Monday.\n<br><br>' +
  '<strong>Refuse</strong> is collected <span class="RoundsTransform">FORTNIGHTLY</span> on\n Monday.\n' +
  ' Your next collection date is\n 28/12/2026.\n<br><br><p>If you think the above is incorrect or is missing <a href="#">please notify us</a></p>';

const ROUNDS_WEEKLY =
  '<h2>When your bins are collected:</h2><strong>Recycling</strong> is collected <span class="RoundsTransform">WEEKLY</span> on Thursday.<br><br>' +
  '<strong>Refuse</strong> is collected <span class="RoundsTransform">WEEKLY</span> on Tuesday.<br><br><p>If you think the above is incorrect</p>';

describe('Lewisham parsing', () => {
  it('reads rounds and the next fortnightly date', () => {
    const r = parseRounds(ROUNDS_FORTNIGHTLY);
    expect(r.rounds).toEqual([
      { name: 'Food waste', frequency: 'weekly', weekday: 1 },
      { name: 'Recycling', frequency: 'weekly', weekday: 1 },
      { name: 'Refuse', frequency: 'fortnightly', weekday: 1 },
    ]);
    expect(r.nextDate).toBe('2026-12-28');
  });

  it('projects weekly rounds from today, including today', () => {
    const out = roundsToCollections(parseRounds(ROUNDS_WEEKLY), NOW, 14);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-17', 'recycling'],
      ['2026-12-21', 'general'],
      ['2026-12-23', 'recycling'],
      ['2026-12-29', 'general'],
      ['2026-12-31', 'recycling'],
    ]);
  });

  it('steps fortnightly rounds from the council date', () => {
    const out = roundsToCollections(parseRounds(ROUNDS_FORTNIGHTLY), NOW, 28);
    expect(out.filter(c => c.bin_type === 'general').map(c => c.date)).toEqual(['2026-12-28', '2027-01-11']);
    expect(out.filter(c => c.bin_type === 'food').map(c => c.date)).toEqual(['2026-12-19', '2026-12-28', '2027-01-04', '2027-01-11']);
    expect(out.every(c => c.date >= '2026-12-17')).toBe(true);
  });

  it('moves a stale fortnightly date forward and skips one with no date', () => {
    const stale = roundsToCollections(
      { rounds: [{ name: 'Refuse', frequency: 'fortnightly', weekday: 1 }], nextDate: '2026-12-07' }, NOW, 14);
    expect(stale.map(c => c.date)).toEqual(['2026-12-19']);
    const none = roundsToCollections(
      { rounds: [{ name: 'Refuse', frequency: 'fortnightly', weekday: 1 }], nextDate: null }, NOW, 14);
    expect(none).toEqual([]);
  });

  it('builds addresses from finder rows', () => {
    const out = lewishamRows([{ Uprn: 900000000021, Title: '1 Example Road, London ZZ1 1ZZ' }, { Uprn: '', Title: 'x' }], PC);
    expect(out).toEqual([{ uprn: '900000000021', display: '1 Example Road, London ZZ1 1ZZ', postcode: PC }]);
  });
});

describe('lewishamAdapter', () => {
  it('POSTs the address finder and the rounds endpoint', async () => {
    freezeClock();
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      const url = new URL(String(input));
      if (url.pathname === '/api/AddressFinder') {
        expect(url.searchParams.get('postcodeOrStreet')).toBe(PC);
        return new Response(JSON.stringify([{ Uprn: '900000000021', Title: '1 Example Road' }]), { status: 200 });
      }
      expect(url.pathname).toBe('/api/roundsinformation');
      expect(url.searchParams.get('uprn')).toBe('900000000021');
      expect(url.searchParams.get('item')).toMatch(/^\{[0-9a-f-]{36}\}$/);
      return new Response(JSON.stringify(ROUNDS_FORTNIGHTLY), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const addresses = await lewishamAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(1);
    const out = await lewishamAdapter.getCollections(addresses[0]);
    expect(out.length).toBeGreaterThan(0);
    expect(out[0].date).toBe('2026-12-19');
  });

  it('throws when the council is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(lewishamAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});
