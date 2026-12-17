// Synthetic tests for the Bristol, Central Bedfordshire, Coventry, Wokingham
// and Haringey adapters. fetch is faked; every address and UPRN is made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bristolAdapter, parseBristolCollections } from '../adapters/bristol';
import {
  centralBedfordshireAdapter,
  parseCentralBedsIcs,
} from '../adapters/central-bedfordshire';
import { coventryAdapter, parseCoventryBartec } from '../adapters/coventry';
import { parseWokinghamSchedule, wokinghamAdapter } from '../adapters/wokingham';
import { haringeyAdapter, parseHaringeyCollections } from '../adapters/haringey';

const PC = 'ZZ1 1ZZ';

type Route = (url: string, init?: RequestInit) => Response | undefined;

function fakeFetch(route: Route) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    return route(url, init) ?? new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', impl);
  return calls;
}

const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status: 200, headers: { 'Content-Type': 'text/html', ...headers } });
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

function bodyOf(init?: RequestInit): string {
  return typeof init?.body === 'string' ? init.body : '';
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Bristol', () => {
  const finder = `<form id="postcodeLookup"><input type="hidden" name="_csrf" value="tok-123" /></form>`;
  const choose = `
    <select id="gazId" name="gazId">
      <option value="">Select</option>
      <option value=UPRN000000000001 title="1 Example Street">1 Example Street</option>
      <option value=UPRN000000000002 title="2 Example Street">2 Example Street</option>
    </select>`;
  const collections = `
    <div><h2><span id="blackWheelieBin180LitresContainerName">Black wheelie bin (180 litres)</span></h2>
      <span id="blackWheelieBin180LitresLastCollectionDate">Tuesday 1 December</span>
      <span id="blackWheelieBin180LitresNextCollectionDate">Tuesday 15 December 2026</span></div>
    <div><h2><span id="foodWasteBinContainerName">Food waste bin</span></h2>
      <span id="foodWasteBinNextCollectionDate">Tuesday 8 December 2026</span></div>`;

  it('starts a session, sends the CSRF token and parses addresses', async () => {
    const calls = fakeFetch((url, init) => {
      if (url.endsWith('/collection-day-finder') && !init?.method) {
        return html(finder, { 'Set-Cookie': 'JSESSIONID=abc; Path=/; HttpOnly' });
      }
      if (url.endsWith('/collection-day-finder/choose-an-address')) return html(choose);
    });
    const addresses = await bristolAdapter.lookupAddresses(PC);
    expect(addresses).toEqual([
      { uprn: 'UPRN000000000001', display: '1 Example Street', postcode: PC },
      { uprn: 'UPRN000000000002', display: '2 Example Street', postcode: PC },
    ]);
    const post = calls[1];
    expect(new URLSearchParams(bodyOf(post.init)).get('_csrf')).toBe('tok-123');
    expect((post.init?.headers as Record<string, string>).Cookie).toBe('JSESSIONID=abc');
  });

  it('posts the gazId and parses the schedule', async () => {
    fakeFetch((url, init) => {
      if (url.endsWith('/collection-day-finder') && !init?.method) return html(finder);
      if (url.endsWith('/your-collections')) {
        expect(new URLSearchParams(bodyOf(init)).get('gazId')).toBe('UPRN000000000001');
        return html(collections);
      }
    });
    const result = await bristolAdapter.getCollections({ uprn: 'UPRN000000000001', display: '1 Example Street', postcode: PC });
    expect(result.map(c => [c.bin_type, c.date])).toEqual([
      ['food', '2026-12-08'],
      ['general', '2026-12-15'],
    ]);
  });

  it('treats a redirect (non-collectable property) as an empty schedule', async () => {
    fakeFetch((url, init) => {
      if (url.endsWith('/collection-day-finder') && !init?.method) return html(finder);
      if (url.endsWith('/your-collections')) return new Response(null, { status: 302, headers: { Location: '/collection-day-finder/choose-an-address' } });
    });
    expect(await bristolAdapter.getCollections({ uprn: 'UPRN000000000009', display: 'x', postcode: PC })).toEqual([]);
    expect(parseBristolCollections('<p>nothing</p>')).toEqual([]);
  });
});

describe('Central Bedfordshire', () => {
  const findPage = `
    <form id="localgov-waste-collection-address-select-form">
      <select class="waste-address" id="edit-uprn" name="uprn" required="required">
        <option value="" selected="selected">Select an address</option>
        <option value="100000000001" >1 Example Street, Testtown</option>
        <option value="100000000002" >2 Example Street, Testtown</option>
      </select>
    </form>`;
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY: Refuse (black bin) and food waste collections',
    'DTSTART;TZID=Europe/London:20270106T070000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY: Recycling and food waste collections',
    'DTSTART;TZID=Europe/London:20270113T070000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY: Garden waste collection (paid subscription)',
    'DTSTART;TZID=Europe/London:20270115T070000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY: Recycling and food waste collections',
    'DTSTART;TZID=Europe/London:20261201T070000',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  it('looks up addresses with a GET to /find', async () => {
    const calls = fakeFetch((url) => (url.includes('/waste-collection-schedule/find?postcode=') ? html(findPage) : undefined));
    const addresses = await centralBedfordshireAdapter.lookupAddresses(PC);
    expect(addresses.map(a => a.uprn)).toEqual(['100000000001', '100000000002']);
    expect(addresses[0].display).toBe('1 Example Street, Testtown');
    expect(calls[0].url).toContain('postcode=ZZ1%201ZZ');
  });

  it('reads the iCal download and splits combined streams', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T09:00:00Z'));
    fakeFetch((url) => (url.endsWith('/download/100000000001') ? new Response(ics, { status: 200 }) : undefined));
    const result = await centralBedfordshireAdapter.getCollections({ uprn: '100000000001', display: '1 Example Street', postcode: PC });
    expect(result.map(c => `${c.bin_type}@${c.date}`)).toEqual([
      'general@2027-01-06',
      'food@2027-01-06',
      'recycling@2027-01-13',
      'food@2027-01-13',
      'garden@2027-01-15',
    ]);
  });

  it('ignores non-calendar responses', () => {
    expect(parseCentralBedsIcs('<html>error</html>')).toEqual([]);
  });
});

describe('Coventry', () => {
  it('runs the address lookup against the Firmstep apibroker', async () => {
    const calls = fakeFetch((url) => {
      if (url.includes('/authapi/isauthenticated')) return json({ 'auth-session': 'sid-1' });
      if (url.includes('runLookup') && url.includes('id=61fa71ad65026')) {
        return json({ integration: { transformed: { rows_data: {
          '100000000001': { display: '1 Example Street, Testtown, ZZ1 1ZZ', uprn: '100000000001' },
          'NA': { display: '', uprn: '' },
        } } } });
      }
    });
    const addresses = await coventryAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toEqual([{ uprn: '100000000001', display: '1 Example Street, Testtown, ZZ1 1ZZ', postcode: PC }]);
    const lookup = calls.find(c => c.url.includes('runLookup'))!;
    expect(lookup.url).toContain('sid=sid-1');
    expect(JSON.parse(bodyOf(lookup.init))).toEqual({ formValues: { 'Section 1': { AddressSearch: { value: PC } } } });
  });

  it('maps Bartec dates and skips the 0001-01-01 placeholder', async () => {
    fakeFetch((url) => {
      if (url.includes('/authapi/isauthenticated')) return json({ 'auth-session': 'sid-2' });
      if (url.includes('id=6a675c200be8f')) {
        return json({ integration: { transformed: { rows_data: { '0': {
          Bartec_Refuse_Date: '2027-01-05T07:00:00',
          Bartec_Recycling_Date: '2027-01-12T07:00:00',
          Bartec_Garden_Date: '0001-01-01T00:00:00',
          Bartec_Food_Date: '2027-01-05T07:00:00',
          Link_Calendar: '',
        } } } } });
      }
    });
    const result = await coventryAdapter.getCollections({ uprn: '100000000001', display: '1 Example Street', postcode: PC });
    expect(result.map(c => `${c.bin_type}@${c.date}`)).toEqual([
      'general@2027-01-05',
      'food@2027-01-05',
      'recycling@2027-01-12',
    ]);
  });

  it('returns nothing for a non-collectable property', () => {
    const zero = JSON.stringify({ integration: { transformed: { rows_data: { '0': {
      Bartec_Refuse_Date: '0001-01-01T00:00:00', Bartec_Recycling_Date: '0001-01-01T00:00:00',
    } } } } });
    expect(parseCoventryBartec(zero).collections).toEqual([]);
  });
});

describe('Wokingham', () => {
  const form = (inner: string, buildId: string) => `
    <form id="search-block-form"><input type="hidden" name="form_build_id" value="search-build" /></form>
    <form class="waste-collection-api-form" id="waste-collection-api-form">
      ${inner}
      <input autocomplete="off" type="hidden" name="form_build_id" value="${buildId}" class="x" />
      <input type="hidden" name="form_id" value="waste_collection_api_form" />
    </form>`;
  const addressPage = form(`
    <select id="edit-address-options" name="address_options">
      <option value="">Choose an address</option>
      <option value="100000000001">1 Example Street</option>
      <option value="100000000002">2 Example Street</option>
    </select>`, 'build-2');
  const schedule = `
    <h3 class="heading">Household waste</h3><p>Your next collection will be:</p>
    <span class="card__date">Wednesday 06/01/2027</span>
    <h3 class="heading">Recycling</h3><p>Your next collection will be:</p>
    <span class="card__date">Wednesday 13/01/2027</span>
    <h3 class="heading">Garden waste</h3><span class="card__date">No collection</span>`;

  it('posts the renamed fields with the waste form build id', async () => {
    const calls = fakeFetch((url, init) => {
      if (init?.method !== 'POST') return html(form('<input name="postcode_search" />', 'build-1'));
      return html(addressPage);
    });
    const addresses = await wokinghamAdapter.lookupAddresses(PC);
    expect(addresses.map(a => a.uprn)).toEqual(['100000000001', '100000000002']);
    const params = new URLSearchParams(bodyOf(calls[1].init));
    expect(params.get('postcode_search')).toBe(PC);
    expect(params.get('form_id')).toBe('waste_collection_api_form');
    expect(params.get('form_build_id')).toBe('build-1');
  });

  it('selects the address and parses the cards', async () => {
    const calls = fakeFetch((url, init) => {
      if (init?.method !== 'POST') return html(form('', 'build-1'));
      const p = new URLSearchParams(bodyOf(init));
      return html(p.get('address_options') ? schedule : addressPage);
    });
    const result = await wokinghamAdapter.getCollections({ uprn: '100000000001', display: '1 Example Street', postcode: PC });
    expect(result.map(c => `${c.bin_type}@${c.date}`)).toEqual(['general@2027-01-06', 'recycling@2027-01-13']);
    const last = new URLSearchParams(bodyOf(calls[calls.length - 1].init));
    expect(last.get('address_options')).toBe('100000000001');
    expect(last.get('form_build_id')).toBe('build-2');
    expect(parseWokinghamSchedule('<p>none</p>')).toEqual([]);
  });
});

describe('Haringey', () => {
  it('searches by postcode and keeps the portal property id', async () => {
    const calls = fakeFetch((url) => (url.endsWith('/api/getPropertySearch')
      ? json({ message: 'OK', data: [
        { name: '1 EXAMPLE STREET, LONDON, ZZ1 1ZZ', postcode: PC, id: '1000001', uprn: '100000000001' },
        { name: '2 EXAMPLE STREET, LONDON, ZZ1 1ZZ', postcode: PC, id: '1000002', uprn: '100000000002' },
      ] })
      : undefined));
    const addresses = await haringeyAdapter.lookupAddresses(PC);
    expect(addresses.map(a => a.uprn)).toEqual(['1000001', '1000002']);
    expect(JSON.parse(bodyOf(calls[0].init))).toEqual({ councilId: '45', searchQuery: PC });
  });

  it('parses upcoming schedules and drops completed ones', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T09:00:00Z'));
    const svc = (serviceName: string, scheduleDescription: string, dates: string[]) => ({
      serviceName, scheduleDescription,
      serviceSchedules: dates.map(d => ({ currentScheduledDate: d, coreStateName: 'Outstanding' })),
    });
    const body = {
      message: 'OK',
      activeServices: [
        svc('Refuse', 'Every Friday fortnightly', ['2026-12-11T06:00:00+00:00', '2026-12-27T06:00:00+00:00']),
        svc('Recycling', 'Every Friday', ['2026-12-18T00:00:00+00:00']),
        svc('Food Waste', 'Every Friday', ['2026-12-18T06:00:00+00:00']),
        svc('Garden Waste', 'Every other Wednesday fortnightly', ['2026-06-09T23:00:00+00:00']),
      ],
    };
    const calls = fakeFetch((url) => (url.endsWith('/api/getCollectionDays') ? json(body) : undefined));
    const result = await haringeyAdapter.getCollections({ uprn: '1000001', display: '1 Example Street', postcode: PC });
    expect(result.map(c => `${c.bin_type}@${c.date}:${c.frequency}`)).toEqual([
      'recycling@2026-12-18:weekly',
      'food@2026-12-18:weekly',
      'general@2026-12-27:fortnightly',
    ]);
    expect(JSON.parse(bodyOf(calls[0].init))).toEqual({ pointId: '1000001', pointType: 'PointAddress', councilId: '45' });
    // BST midnight timestamps land on the UK calendar day
    expect(parseHaringeyCollections(JSON.stringify(body), new Date('2026-06-01T00:00:00Z'))
      .find(c => c.bin_type === 'garden')?.date).toBe('2026-06-10');
  });
});
