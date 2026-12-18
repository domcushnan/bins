// Synthetic tests for the West Lindsey and Melton adapters. fetch is
// faked; nothing leaves the process. Postcodes, ids and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LookupBlockedError } from '../parsing';
import {
  extractBinHtml,
  locationsToAddresses,
  parseBinHtml,
  parseJsonp,
  westLindseyAdapter,
} from '../adapters/west-lindsey';
import { meltonAdapter, parseAddressList, parseCollectionsPage } from '../adapters/melton';

const PC = 'ZZ1 1ZZ';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-17T09:00:00Z'));
}

// ── West Lindsey ─────────────────────────────────────────────────────────────

const WL_FIND = 'cb(' + JSON.stringify({
  Error: null,
  Locations: [
    { Id: 11111, Description: '1 Sample Lane Testville', X: 1, Y: 2 },
    { Id: 22222, Description: '2 Sample Lane Testville', X: 3, Y: 4 },
  ],
  TotalHits: 2,
}) + ');';

const WL_BIN_HTML =
  '<p class="auroraHeader">Your Bin Collection Day</p><ul class="auroraList"><li class="auroraListItem">Your next collection day for:<ul>' +
  "<li><span class='wasterBLACK'>BLACK</span> bin is Monday, 21/12<br />and then 5/01. Your usual collection day for <span class='wasterBLACK'>BLACK</span> bins is Tuesday</li>" +
  "<li><span class='wasterBLUE'>BLUE</span> bin is Tuesday, 12/01<br />Your usual collection day for <span class='wasterBLUE'>BLUE</span> bins is Tuesday</li>" +
  "<li><span class='wasterPURPLE'>PURPLE</span> bin is Tuesday, 15/12<br />and then 12/01. Your usual collection day</li>" +
  "<li><span class='wasterORANGE'>ORANGE</span> bin is Monday, 21/12<br />and then 29/12. Your usual collection day</li>" +
  "<li><span class='wasterGREEN'>GREEN</span> bin is undefined.<br />Your usual collection day</li>" +
  '</ul></li></ul>';

const WL_PAGE =
  '(function injectCss(){ var x = 1; })();\n' +
  `document.getElementById("DR1").innerHTML=${JSON.stringify(WL_BIN_HTML)};\n` +
  'document.getElementById("DR2").innerHTML="<p>calendar</p>";\n';

describe('West Lindsey parsing', () => {
  it('unwraps the JSONP address answer', () => {
    const out = locationsToAddresses(parseJsonp(WL_FIND), PC);
    expect(out.map(a => a.uprn)).toEqual(['11111', '22222']);
    expect(out[0].display).toBe('1 Sample Lane Testville');
  });

  it('throws when the service reports an error', () => {
    expect(() => locationsToAddresses({ Error: 'boom', Locations: [] }, PC)).toThrow(/error/);
    expect(() => parseJsonp('<html>')).toThrow();
  });

  it('extracts the bin section and infers years', () => {
    const html = extractBinHtml(WL_PAGE);
    expect(html).toBe(WL_BIN_HTML);
    const out = parseBinHtml(html!, new Date('2026-12-17T09:00:00Z'));
    expect(out.map(c => [c.date, c.colour, c.bin_type])).toEqual([
      ['2026-12-21', 'black', 'general'],
      ['2026-12-21', 'orange', 'food'],
      ['2026-12-29', 'orange', 'food'],
      ['2027-01-05', 'black', 'general'],
      ['2027-01-12', 'blue', 'recycling'],
      ['2027-01-12', 'purple', 'recycling'],
    ]);
  });
});

describe('westLindseyAdapter', () => {
  it('looks up addresses and the schedule', async () => {
    freezeTime();
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/findLocation')) return new Response(WL_FIND);
      if (url.includes('/getpage')) return new Response(WL_PAGE);
      return new Response('nope', { status: 404 });
    }));
    const addresses = await westLindseyAdapter.lookupAddresses('zz11zz');
    expect(addresses).toHaveLength(2);
    expect(new URL(urls[0]).searchParams.get('address')).toBe('ZZ11ZZ');
    const out = await westLindseyAdapter.getCollections(addresses[1]);
    expect(out).toHaveLength(6);
    expect(new URL(urls[1]).searchParams.get('query')).toBe('id=22222');
  });

  it('returns [] for a postcode with no locations', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('cb({"Error":null,"Locations":[],"TotalHits":0});')));
    await expect(westLindseyAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })));
    await expect(westLindseyAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws when the schedule script is unrecognised', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('alert(1);')));
    await expect(westLindseyAdapter.getCollections({ uprn: '11111', display: 'x', postcode: PC }))
      .rejects.toThrow(/unexpected/);
  });
});

// ── Melton ───────────────────────────────────────────────────────────────────

const MELTON_ADDRESSES =
  '<html><h1>Bin Collection Dates</h1><ul id="selectaddress" class="item-list arrow-list">' +
  '<li class=""><a href="set-location?id=900000011&redirect=collections&rememberloc=">1 Fake Close, Testbury ZZ1 1ZZ</a></li>' +
  '<li class=""><a href="set-location?id=900000012&amp;redirect=collections&amp;rememberloc=">2 Fake Close, Testbury ZZ1 1ZZ</a></li>' +
  '</ul></html>';

const MELTON_COLLECTIONS =
  '<html><h1>Bin Collection Dates</h1><ul class="three-in-row">' +
  '<li class="box-item dark-blue"><h2>Refuse</h2><p>Next refuse collections will be:</p><p><strong>14/12/2026, and then 04/01/2027</strong></p></li>' +
  '<li class="box-item burgundy"><h2>Recycling</h2><p>Next recycling collections will be:</p><p><strong>28/12/2026, and then 11/01/2027</strong></p></li>' +
  '<li class="box-item purple"><h2>Download</h2></li>' +
  '</ul></html>';

describe('Melton parsing', () => {
  it('reads the address links', () => {
    const out = parseAddressList(MELTON_ADDRESSES, PC);
    expect(out.map(a => a.uprn)).toEqual(['900000011', '900000012']);
    expect(out[1].display).toBe('2 Fake Close, Testbury ZZ1 1ZZ');
  });

  it('parses the collection boxes and drops past dates', () => {
    const out = parseCollectionsPage(MELTON_COLLECTIONS, '2026-12-17');
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-28', 'recycling'],
      ['2027-01-04', 'general'],
      ['2027-01-11', 'recycling'],
    ]);
  });
});

describe('meltonAdapter', () => {
  it('selects the location with a session cookie and reads the dates', async () => {
    freezeTime();
    const calls: Array<{ url: string; cookie?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, cookie: (init?.headers as Record<string, string> | undefined)?.Cookie });
      if (url.includes('/set-location')) {
        return new Response(null, {
          status: 302,
          headers: { location: '/collections', 'set-cookie': 'PHPSESSID=s1; path=/' },
        });
      }
      if (url.includes('address=')) return new Response(MELTON_ADDRESSES);
      return new Response(MELTON_COLLECTIONS);
    }));
    const addresses = await meltonAdapter.lookupAddresses(PC);
    expect(addresses).toHaveLength(2);
    const out = await meltonAdapter.getCollections(addresses[0]);
    expect(out).toHaveLength(3);
    expect(new URL(calls[1].url).searchParams.get('id')).toBe('900000011');
    expect(new URL(calls[1].url).searchParams.get('rememberloc')).toBe('');
    expect(calls[2].cookie).toBe('PHPSESSID=s1');
  });

  it('returns [] when the postcode has no addresses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<h1>Bin Collection Dates</h1><p>No results</p>')));
    await expect(meltonAdapter.lookupAddresses(PC)).resolves.toEqual([]);
  });

  it('rejects when the address lookup is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })));
    await expect(meltonAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on an unexpected page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>maintenance</html>')));
    await expect(meltonAdapter.lookupAddresses(PC)).rejects.toThrow(/unexpected/);
  });
});
