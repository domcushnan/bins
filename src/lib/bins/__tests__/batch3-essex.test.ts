// Synthetic tests for the Basildon, Chelmsford and Colchester adapters. fetch
// is faked; nothing leaves the process. Postcodes, ids and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  basildonAdapter,
  propertiesToAddresses,
  servicesToCollections,
} from '../adapters/basildon';
import {
  chelmsfordAdapter,
  findBlockId,
  parseRoundCalendar,
  parseSearchResults,
} from '../adapters/chelmsford';
import {
  calendarToCollections,
  colchesterAdapter,
  llpgsToAddresses,
} from '../adapters/colchester';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-17T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// ── Basildon ────────────────────────────────────────────────────────────────

const BASILDON_SERVICES = {
  general_waste: {
    name: 'Non-Recyclable Waste Collection - Black Bag',
    container: 'Black Sacks',
    frequency: 'Weekly',
    current_collection_active: true,
    current_collection_date: '2026-12-17',
    next_collection_active: true,
    next_collection_date: '2026-12-24',
  },
  glass_waste: {
    name: 'Glass Bottles and Jars Collection - Orange Box',
    container: 'Orange Box',
    frequency: 'Fortnightly',
    current_collection_active: true,
    current_collection_date: '2026-12-10',
    next_collection_active: true,
    next_collection_date: '2027-01-04',
    next_collection_reason: 'Changes due to Christmas',
  },
  food_waste: {
    name: 'Food Waste Collection - Green Caddy',
    container: 'Green Caddy',
    frequency: 'Weekly',
    current_collection_active: false,
    current_collection_date: '2026-12-18',
    next_collection_active: true,
    next_collection_date: '2026-12-24',
  },
  green_waste: {
    name: 'Garden Waste Collection - Green Wheelie Bin',
    container: 'Green Wheelie Bin',
    frequency: 'Weekly',
    current_collection_active: true,
    current_collection_date: '2026-12-18',
    subscription: { active: false },
  },
  bulky_waste: { name: 'Bulky Waste', container: 'Bulky Waste', booking: null },
};

describe('Basildon', () => {
  it('maps properties to addresses and drops rows without a numeric UPRN', () => {
    const out = propertiesToAddresses(
      [
        { uprn: '900000001', line1: '1 Example Road' },
        { uprn: 900000002, houseno: '2', street: 'Example Road' },
        { uprn: 'x', line1: 'Bad row' },
      ],
      PC,
    );
    expect(out).toEqual([
      { uprn: '900000001', display: '1 Example Road', postcode: PC },
      { uprn: '900000002', display: '2 Example Road', postcode: PC },
    ]);
  });

  it('keeps active upcoming collections, skipping bulky waste and lapsed garden waste', () => {
    const out = servicesToCollections(BASILDON_SERVICES, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-17', 'general', 'black', 'weekly'],
      ['2026-12-24', 'general', 'black', 'weekly'],
      ['2026-12-24', 'food', 'green', 'weekly'],
      ['2027-01-04', 'glass', 'orange', 'fortnightly'],
    ]);
    expect(out[3].notes).toContain('Christmas');
  });

  it('runs both API calls with the postcode and UPRN in a JSON body', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body));
      if (url.endsWith('/listPropertiesByPostcode')) {
        expect(body).toEqual({ postcode: PC });
        return json({ properties: [{ uprn: '900000001', line1: '1 Example Road' }] });
      }
      expect(url.endsWith('/getPropertyRefuseInformation')).toBe(true);
      expect(body).toEqual({ uprn: '900000001' });
      return json({ refuse: { available_services: BASILDON_SERVICES } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const addresses = await basildonAdapter.lookupAddresses(' zz1  1zz ');
    expect(addresses).toHaveLength(1);
    const out = await basildonAdapter.getCollections(addresses[0]);
    expect(out).toHaveLength(4);
    expect(fetchMock.mock.calls.every(c => String(c[0]).startsWith('https://basildonportal.azurewebsites.net/api/'))).toBe(true);
  });

  it('throws on HTTP failure and on an unexpected body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 500 })));
    await expect(basildonAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
    vi.stubGlobal('fetch', vi.fn(async () => json({ nope: true })));
    await expect(basildonAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC })).rejects.toThrow(
      /unexpected/,
    );
  });
});

// ── Chelmsford ──────────────────────────────────────────────────────────────

const CHELMSFORD_FORM = `<form method="get" id="search-555" data-block-id="555">
  <input type="text" id="555_keyword" name="555_keyword" value=""></form>
  <p>Nothing selected yet or no results.</p>`;

function chelmsfordItem(address: string, waste: string): string {
  return `<details name="directories-details" class="directories-accordion__item">
    <summary class="directories-accordion__summary">${address}</summary>
    <div class="directories-accordion__content"><dl><dt>Waste</dt><dd>${waste}</dd></dl></div>
  </details>`;
}

const ROUND_LINK =
  '<p>This property is covered by the Monday Z collection round. You can <a href="https://www.chelmsford.gov.uk/bins-and-recycling/check-your-collection-day/monday-z-collection-calendar/">view the calendar</a>.</p>';
const NO_ROUND_TEXT = '<p>We are currently unable to display the Recycling and Waste collections for this property.</p>';

const chelmsfordPage = (items: string[], nextPage?: number) =>
  `<div class="directories-search-container directories-search">${CHELMSFORD_FORM}</div>` +
  `<div class="directories-accordion">${items.join('')}</div>` +
  (nextPage ? `<a href="?555_keyword=${encodeURIComponent(PC)}&amp;555_page=${nextPage}#search-555">Next</a>` : '');

const CHELMSFORD_CALENDAR = `<h2></h2><h2>December 2026</h2><ul>
  <li><p>Monday 14 December: food waste, black bin, green box, card sack</p></li>
  <li><p>Monday 21 December: food waste, brown bin, paper sack, plastic and cartons bag</p></li>
  <li><p>Monday 28 December: food waste, black bin, green box, card sack</p></li></ul>
  <h2>January 2027</h2><ul><li><p>Tuesday 5 January: food waste, brown bin, paper sack, plastic and cartons bag</p></li></ul>
  <h2 class="h4">Also in this section</h2>`;

describe('Chelmsford', () => {
  it('reads the search block id from the form', () => {
    expect(findBlockId(CHELMSFORD_FORM)).toBe('555');
  });

  it('turns search results into round-based address ids', () => {
    const html = chelmsfordPage([
      chelmsfordItem('1 Example Road, Testtown, ZZ1 1ZZ', ROUND_LINK),
      chelmsfordItem('2 Example Road, Testtown, ZZ1 1ZZ', NO_ROUND_TEXT),
    ]);
    expect(parseSearchResults(html, PC, 3)).toEqual([
      { uprn: 'monday-z-collection-calendar#3', display: '1 Example Road, Testtown, ZZ1 1ZZ', postcode: PC },
      { uprn: 'none#4', display: '2 Example Road, Testtown, ZZ1 1ZZ', postcode: PC },
    ]);
  });

  it('parses the round calendar, merging same-day recycling items', () => {
    const out = parseRoundCalendar(CHELMSFORD_CALENDAR, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-21', 'food'],
      ['2026-12-21', 'garden'],
      ['2026-12-21', 'recycling'],
      ['2026-12-28', 'food'],
      ['2026-12-28', 'general'],
      ['2026-12-28', 'glass'],
      ['2026-12-28', 'recycling'],
      ['2027-01-05', 'food'],
      ['2027-01-05', 'garden'],
      ['2027-01-05', 'recycling'],
    ]);
    expect(out[2].notes).toBe('paper sack, plastic and cartons bag');
    expect(out.find(c => c.bin_type === 'general')?.colour).toBe('black');
  });

  it('follows result pages and fetches the round calendar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('monday-z-collection-calendar')) return new Response(CHELMSFORD_CALENDAR);
        if (url.includes('555_page=2')) {
          return new Response(chelmsfordPage([chelmsfordItem('3 Example Road', ROUND_LINK)]));
        }
        if (url.includes('555_keyword=')) {
          return new Response(
            chelmsfordPage([chelmsfordItem('1 Example Road', ROUND_LINK), chelmsfordItem('2 Example Road', NO_ROUND_TEXT)], 2),
          );
        }
        return new Response(chelmsfordPage([]));
      }),
    );
    const addresses = await chelmsfordAdapter.lookupAddresses(PC);
    expect(addresses.map(a => a.uprn)).toEqual([
      'monday-z-collection-calendar#0',
      'none#1',
      'monday-z-collection-calendar#2',
    ]);
    expect(urls[1]).toContain(`555_keyword=${encodeURIComponent(PC)}`);
    expect(await chelmsfordAdapter.getCollections(addresses[1])).toEqual([]);
    const out = await chelmsfordAdapter.getCollections(addresses[0]);
    expect(out.length).toBeGreaterThan(0);
    expect(urls.at(-1)).toBe(
      'https://www.chelmsford.gov.uk/bins-and-recycling/check-your-collection-day/monday-z-collection-calendar/',
    );
  });

  it('rejects odd round ids and throws on HTTP failure', async () => {
    await expect(
      chelmsfordAdapter.getCollections({ uprn: '../evil#0', display: 'x', postcode: PC }),
    ).rejects.toThrow(/invalid round/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(chelmsfordAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 503/);
  });
});

// ── Colchester ──────────────────────────────────────────────────────────────

const GUID_A = '0000aaaa-1111-2222-3333-444455556666';
const GUID_B = '0000bbbb-1111-2222-3333-444455556666';

const COLCHESTER_CAL = {
  Weeks: [
    {
      Rows: {
        Tuesday: [{ Name: 'Non-recyclable rubbish' }, { Name: 'Food waste' }],
        Thursday: [{ Name: 'Glass' }, { Name: 'Mixed recycling' }],
      },
      WeekOne: true,
    },
    {
      Rows: {
        Tuesday: [{ Name: 'Food waste' }],
        Thursday: [{ Name: 'Garden waste' }],
      },
      WeekOne: false,
    },
  ],
  DatesOfFirstCollectionDays: { Tuesday: '2026-12-15T00:00:00', Thursday: '2026-12-17T00:00:00' },
};

describe('Colchester', () => {
  it('sorts addresses by house number and keeps the GUID as the id', () => {
    const out = llpgsToAddresses(
      [
        { new_llpgid: GUID_B, new_name: '10 Example Road', new_paon: '10', new_postcoide: PC },
        { new_llpgid: GUID_A, new_name: '2 Example Road', new_paon: '2', new_saon: 'Flat 1', new_postcoide: PC },
        { new_llpgid: 'not-a-guid', new_name: 'Bad row' },
      ],
      PC,
    );
    expect(out).toEqual([
      { uprn: GUID_A, display: 'Flat 1, 2 Example Road', postcode: PC },
      { uprn: GUID_B, display: '10 Example Road', postcode: PC },
    ]);
  });

  it('projects the two-week pattern forward from the first collection dates', () => {
    const out = calendarToCollections(COLCHESTER_CAL, NOW);
    const firstWeeks = out.filter(c => c.date <= '2026-12-31').map(c => [c.date, c.bin_type, c.frequency]);
    expect(firstWeeks).toEqual([
      ['2026-12-17', 'glass', 'fortnightly'],
      ['2026-12-17', 'recycling', 'fortnightly'],
      ['2026-12-22', 'food', 'weekly'],
      ['2026-12-24', 'garden', 'fortnightly'],
      ['2026-12-29', 'food', 'weekly'],
      ['2026-12-29', 'general', 'fortnightly'],
      ['2026-12-31', 'glass', 'fortnightly'],
      ['2026-12-31', 'recycling', 'fortnightly'],
    ]);
    expect(out.every(c => c.date >= '2026-12-17' && c.date <= '2027-02-11')).toBe(true);
  });

  it('steps a single-week pattern fortnightly', () => {
    const out = calendarToCollections(
      { Weeks: [{ Rows: { Monday: [{ Name: 'Non-recyclable rubbish' }] } }], DatesOfFirstCollectionDays: { Monday: '2026-12-21T00:00:00' } },
      NOW,
    );
    expect(out.slice(0, 3).map(c => c.date)).toEqual(['2026-12-21', '2027-01-04', '2027-01-18']);
  });

  it('queries the address table by postcode and fetches the calendar by GUID', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.startsWith('https://www.colchester.gov.uk/_api/new_llpgs?')) {
          return json({ value: [{ new_llpgid: GUID_A, new_name: '1 Example Road', new_paon: '1' }] });
        }
        if (url === `https://new-llpg-app.azurewebsites.net/api/calendar/${GUID_A}`) return json(COLCHESTER_CAL);
        return new Response('not found', { status: 404 });
      }),
    );
    const addresses = await colchesterAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(1);
    expect(decodeURIComponent(urls[0])).toContain(`(new_postcoide eq '${PC}')`);
    const out = await colchesterAdapter.getCollections(addresses[0]);
    expect(out.length).toBeGreaterThan(5);
  });

  it('refuses malformed postcodes and ids, and throws on HTTP failure', async () => {
    const fetchMock = vi.fn(async () => new Response('down', { status: 502 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await colchesterAdapter.lookupAddresses("ZZ1 1ZZ') or (1 eq 1")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(colchesterAdapter.getCollections({ uprn: '123', display: 'x', postcode: PC })).rejects.toThrow(
      /invalid address id/,
    );
    await expect(colchesterAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 502/);
  });
});
