// Synthetic tests for the batch 12 "north" adapters: Derbyshire Dales,
// Broxtowe and Hyndburn. fetch is faked; nothing leaves the process.
// Postcodes, UPRNs and addresses are made up.
import { collectionLabel } from '../collection-label';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  derbyshireDalesAdapter,
  parseDerbyshireDalesCollections,
  WRITES_ON_LOOKUP as DD_WRITES,
} from '../adapters/derbyshire-dales';
import { broxtoweAddresses, broxtoweSelection, broxtoweAdapter, parseBroxtoweCollections } from '../adapters/broxtowe';
import { hyndburnAdapter, parseHyndburnCollections } from '../adapters/hyndburn';
import { parseRenderFormAddresses, spacedPostcode } from '../adapters/_renderform-lookup';
import { aesEncrypt } from '../adapters/_itouchvision';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function freezeTime() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

type Handler = (url: string, init?: RequestInit) => Response;
function stubFetch(handler: Handler) {
  const fn = vi.fn(async (input: string | URL, init?: RequestInit) => handler(String(input), init));
  vi.stubGlobal('fetch', fn);
  return fn;
}

// ── RenderForm (Derbyshire Dales, Broxtowe) ──────────────────────────────────

function renderFormPage(field: string) {
  return `<html><form id="edit-item" method="post" action="/RenderForm">
<input name="__RequestVerificationToken" type="hidden" value="tok123" />
<input type="hidden" name="FormGuid" value="guid-1" id="form-guid" />
<input type="hidden" name="ObjectTemplateID" value="1" />
<input type="hidden" name="Trigger" id="form-trigger" />
<input name="${field}" type="hidden" id="${field}" />
<input name="${field}-text" type="text" id="${field}-text" />
</form></html>`;
}

function stubRenderForm(field: string, lookupBody: unknown, resultHtml: string) {
  return stubFetch((url, init) => {
    if (url.endsWith('/core/addresslookup')) return Response.json(lookupBody);
    if (url.endsWith('/renderform/Form')) {
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('__RequestVerificationToken')).toBe('tok123');
      expect(body.get(field)).toBe('U900000002');
      expect(body.get('Trigger')).toBe('submit');
      expect((init?.headers as Record<string, string>).Cookie).toContain('af=1');
      return new Response(resultHtml, { status: 200 });
    }
    return new Response(renderFormPage(field), { status: 200, headers: { 'set-cookie': 'af=1; path=/' } });
  });
}

describe('RenderForm helpers', () => {
  it('spaces postcodes', () => {
    expect(spacedPostcode('zz11zz')).toBe('ZZ1 1ZZ');
  });

  it('reads both address response shapes', () => {
    expect(parseRenderFormAddresses({ U900000001: '1 Test Street' }, PC, 'X')).toEqual([
      { uprn: '900000001', display: '1 Test Street', postcode: PC },
    ]);
    expect(
      parseRenderFormAddresses([{ Key: 'U900000002', Value: '2 Test Street' }, { Key: 'bad', Value: 'x' }], PC, 'X'),
    ).toEqual([{ uprn: '900000002', display: '2 Test Street', postcode: PC }]);
    expect(parseRenderFormAddresses([], PC, 'X')).toEqual([]);
    expect(() => parseRenderFormAddresses('nope', PC, 'X')).toThrow();
  });
});

const DD_RESULT = `<h2 class="page-title">Your Collections</h2>
<div class="row"><div class="col-sm-5"><strong>Tuesday</strong> 15 December, 2026</div><div class="col-sm-6"><strong>Domestic Waste 140L Bin</strong></div><div class="col-sm-1"><img src="/BinImages/grey-bin.png"></div></div>
<div class="row"><div class="col-sm-5"><strong>Tuesday</strong> 22 December, 2026</div><div class="col-sm-6"><strong>Domestic Waste 140L Bin</strong></div><div class="col-sm-1"><img src="/BinImages/grey-bin.png"></div></div>
<div class="row"><div class="col-sm-5"><strong>Tuesday</strong> 22 December, 2026</div><div class="col-sm-6"><strong>Food Waste 23L Caddy</strong></div><div class="col-sm-1"><img src="/BinImages/kerb-caddy.png"></div></div>
<div class="row"><div class="col-sm-5"><strong>Tuesday</strong> 29 December, 2026</div><div class="col-sm-6"><strong>Recycling 240L Waste Bin</strong></div><div class="col-sm-1"><img src="/BinImages/blue-bin.png"></div></div>
<div class="row"><div class="col-sm-5"><strong>Tuesday</strong> 12 January, 2027</div><div class="col-sm-6"><strong>Garden Waste 240L Bin</strong></div><div class="col-sm-1"><img src="/BinImages/green-bin.png"></div></div>
<script>document.title = "Submission Complete";</script>`;

describe('Derbyshire Dales', () => {
  it('keeps separate recycling containers on a single dated visit', () => {
    const row = DD_RESULT.split('\n').find(line=>line.includes('Recycling 240L'))!;
    const extra = row.replace('Recycling 240L Waste Bin','Recycling Paper Bag');
    const visits = parseDerbyshireDalesCollections(DD_RESULT + row + extra, NOW);
    const recycling = visits.filter(v=>v.bin_type==='recycling');
    expect(recycling).toHaveLength(1);
    expect(collectionLabel('E07000035',recycling[0])).toBe('Recycling 240L Waste Bin + Recycling Paper Bag');
  });

  it('flags that a schedule lookup submits the form', () => {
    expect(DD_WRITES).toBe(true);
  });

  it('parses upcoming collections and drops past ones', () => {
    const out = parseDerbyshireDalesCollections(DD_RESULT, NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'general', 'grey'],
      ['2026-12-22', 'food', 'grey'],
      ['2026-12-29', 'recycling', 'blue'],
      ['2027-01-12', 'garden', 'green'],
    ]);
  });

  it('throws on an unexpected page', () => {
    expect(() => parseDerbyshireDalesCollections('<html>error</html>', NOW)).toThrow();
  });

  it('looks up addresses and collections', async () => {
    freezeTime();
    stubRenderForm('FF2924', { U900000001: '1 Test Street', U900000002: '2 Test Street' }, DD_RESULT);
    const addresses = await derbyshireDalesAdapter.lookupAddresses('zz11zz');
    expect(addresses).toHaveLength(2);
    const out = await derbyshireDalesAdapter.getCollections(addresses[1]);
    expect(out).toHaveLength(4);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('denied', { status: 403 }));
    await expect(derbyshireDalesAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

const BX_RESULT = `<div><h2 class="bartec"><b>Premises Collections</b></h2>
<table class="bartec">
<tr><td><B>Bin Type</B></td><td><B>Collection Day</B></td><td><B>Last Collection</B></td><td><B>Next Collection</B></td></tr>
<tr><td>BLACK 240L</td><td>Wednesday</td><td>Wednesday, 16 December 2026</td><td>Wednesday, 30 December 2026</td></tr>
<tr><td>GREEN 240L</td><td>Tuesday</td><td>Tuesday, 08 December 2026</td><td>Tuesday, 22 December 2026</td></tr>
<tr><td>GLASS BAG</td><td>Wednesday</td><td>Wednesday, 25 November 2026</td><td>Wednesday, 23 December 2026</td></tr>
<tr><td>BROWN 240L</td><td>Tuesday</td><td>Tuesday, 04 August 2026</td><td>Tuesday, 15 December 2026</td></tr>
</table></div><script>document.title = "Bin Details";</script>`;

describe('Broxtowe', () => {
  it('only reads Bin Details for a postcode-matched option and coalesces repeated clicks',async()=>{
    freezeTime();
    const requests=stubRenderForm('FF5683',[
      {Key:'U900000001',Value:'1 Test Street, ZZ1 2ZZ'},
      {Key:'U900000002',Value:'2 Test Street, ZZ1 1ZZ'},
    ],BX_RESULT);
    const offers=await broxtoweAddresses(PC);
    expect(offers.map(a=>a.uprn)).toEqual(['bx-900000002']);
    expect(await broxtoweSelection(PC,'bx-900000001')).toBeNull();
    expect(requests).toHaveBeenCalledTimes(1);
    const pair=await Promise.all(offers.concat(offers).map(a=>broxtoweSelection(PC,a.uprn)));
    expect(requests).toHaveBeenCalledTimes(3);
    for (const result of pair) {
      expect(result?.address).toBe(offers[0].display);
      expect(result?.collections.map(c=>collectionLabel('E07000172',c))).toEqual([
        'Green-lidded bin (recycling)','Glass bag','Black-lidded bin (general waste)',
      ]);
    }
  });

  it('reads next collections from the table', () => {
    const out = parseBroxtoweCollections(BX_RESULT, NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-22', 'recycling', 'green'],
      ['2026-12-23', 'glass', 'red'],
      ['2026-12-30', 'general', 'black'],
    ]);
  });

  it('throws on an unexpected page', () => {
    expect(() => parseBroxtoweCollections('<html>oops</html>', NOW)).toThrow();
  });

  it('looks up addresses and collections', async () => {
    freezeTime();
    const fetchMock = stubRenderForm(
      'FF5683',
      [{ Key: 'U900000001', Value: '1 Test Street' }, { Key: 'U900000002', Value: '2 Test Street' }],
      BX_RESULT,
    );
    const addresses = await broxtoweAdapter.lookupAddresses(PC);
    expect(addresses.map((a) => a.uprn)).toEqual(['900000001', '900000002']);
    const lookupBody = new URLSearchParams(String(fetchMock.mock.calls[0][1]?.body));
    expect(lookupBody.get('searchNlpg')).toBe('True');
    expect(await broxtoweAdapter.getCollections(addresses[1])).toHaveLength(3);
  });

  it('returns [] for a postcode with no addresses', async () => {
    stubFetch(() => Response.json([]));
    expect(await broxtoweAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('denied', { status: 403 }));
    await expect(broxtoweAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Hyndburn (iTouchVision iApp) ─────────────────────────────────────────────

const HY_COLLECTIONS = {
  collectionDay: [
    { binType: 'REFUSE', binColor: '#000000', collectionDay: '21-12-2026', followingDay: '04-01-2027', description: 'General refuse collection.' },
    { binType: 'RECYCLING - BLUE', binColor: '#0000FF', collectionDay: '11-01-2027', followingDay: '08-02-2027', description: 'Mixed plastics, cans and glass.' },
    { binType: 'RECYCLING - BROWN', binColor: '#A52A2A', collectionDay: '14-12-2026', followingDay: '11-01-2027', description: 'Paper and cardboard.' },
  ],
};

describe('Hyndburn', () => {
  it('keeps one visit per colour and leaves irregular gaps unspecified',()=>{
    const shifted={binType:'RECYCLING - BROWN',collectionDay:'24-12-2026',followingDay:'22-01-2027'};
    const out=parseHyndburnCollections({collectionDay:[shifted,shifted,{...shifted,binType:'RECYCLING - BLUE'}]},NOW);
    expect(out.map(c=>c.colour)).toEqual(['brown','blue','brown','blue']);
    expect(out.every(c=>c.frequency==='unknown')).toBe(true);
  });
  it('parses collection days', () => {
    const out = parseHyndburnCollections(HY_COLLECTIONS, NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-21', 'general', 'black', 'fortnightly'],
      ['2027-01-04', 'general', 'black', 'fortnightly'],
      ['2027-01-11', 'recycling', 'blue', 'four-weekly'],
      ['2027-01-11', 'recycling', 'brown', 'four-weekly'],
      ['2027-02-08', 'recycling', 'blue', 'four-weekly'],
    ]);
  });

  it('looks up addresses and collections through the encrypted API', async () => {
    freezeTime();
    const fetchMock = stubFetch((url) => {
      if (url.endsWith('kmbd/address')) {
        return new Response(aesEncrypt({ ADDRESS: [{ UPRN: 900000001, FULL_ADDRESS: '1 Test Street' }] }));
      }
      if (url.endsWith('kmbd/collectionDay')) return new Response(aesEncrypt(HY_COLLECTIONS));
      return new Response('?', { status: 404 });
    });
    const addresses = await hyndburnAdapter.lookupAddresses('zz11zz');
    expect(addresses).toEqual([{ uprn: '900000001', display: '1 Test Street', postcode: PC }]);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/itouchvision\.app\//);
    const out = await hyndburnAdapter.getCollections(addresses[0]);
    expect(out.length).toBeGreaterThan(0);
  });

  it('returns [] when the postcode has no addresses', async () => {
    stubFetch(() => new Response(aesEncrypt({ ADDRESS: [] })));
    expect(await hyndburnAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('denied', { status: 403 }));
    await expect(hyndburnAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws when the schedule call fails', async () => {
    stubFetch(() => new Response('down', { status: 500 }));
    await expect(
      hyndburnAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC }),
    ).rejects.toThrow(/HTTP 500/);
  });
});

