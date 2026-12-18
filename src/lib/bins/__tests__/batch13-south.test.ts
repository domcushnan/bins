// Synthetic tests for the Gosport, Torbay and Somerset adapters. fetch is
// faked; nothing leaves the process. Postcodes, references and addresses are
// made up.
import { collectionLabel } from '../collection-label';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  gosportAdapter,
  parseGosportAddresses,
  parseGosportCollections,
  readGosportForm,
  readGosportVariables,
} from '../adapters/gosport';
import { parseTorbayCollections, torbayAdapter, WRITES_ON_LOOKUP as TORBAY_WRITES } from '../adapters/torbay';
import { parseSomersetAddresses, parseSomersetCollections, somersetAdapter } from '../adapters/somerset';
import { aesDecrypt, aesEncrypt } from '../adapters/_itouchvision';
import { LookupBlockedError } from '../parsing';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
    handler(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

function html(body: string, headers: Record<string, string> = {}) {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html', ...headers } });
}

function bodyOf(init?: RequestInit): URLSearchParams {
  return new URLSearchParams(String(init?.body ?? ''));
}

// ── Gosport ─────────────────────────────────────────────────────────────────

const F = 'QUERYWARDSCOLLECTIONSWS';
const ACTION = '/apiserver/formsservice/http/processsubmission?pageSessionId=ps1&amp;fsid=s1&amp;fsn=n1';

function gosportPage(vars: Record<string, unknown> | null, extra = '') {
  const encoded = vars ? Buffer.from(JSON.stringify(vars)).toString('base64') : '';
  return `<html><script>var ${F}SerializedVariables = "${encoded}";</script>
<form action="${ACTION}" method="post" id="${F}_FORM">
<input type="hidden" name="${F}_PAGESESSIONID" value="ps1"/>
<input type="hidden" name="${F}_SESSIONID" value="s1"/>
<input type="hidden" name="${F}_NONCE" value="n1"/>
<input type="hidden" name="${F}_VARIABLES" value=""/>
<input type="hidden" name="${F}_PAGENAME" value="PAGE1"/>
<input type="text" name="${F}_PAGE1_POSTCODE" value=""/>
<button type="submit" name="${F}_FORMACTION_NEXT" value="${F}_PAGE1_GETADDRESSES">Search</button>
${extra}</form></html>`;
}

const GOSPORT_VARS = {
  RSARRAY: {
    value: [
      ['', 'Select an address from the dropdown', ''],
      ['90000001', ' 1 EXAMPLE ROAD, TESTTOWN, ', ''],
      ['90000002', ' 2 EXAMPLE ROAD, TESTTOWN, ', ''],
      ['90000001', ' 1 EXAMPLE ROAD, TESTTOWN, ', ''],
    ],
  },
  SEARCHREF: { value: '' },
  SEARCHUPRN: { value: '' },
};

const GOSPORT_RESULT = `<html><form id="${F}_FORM"><p>Results: Upcoming collections for the searched postcode: ${PC}</p>
<style>.Dom1 { color: white }</style>
<div class="Dom1">The Domestic Waste Collection Service is scheduled to be collected on 15/12/2026</div>
<div class="Rec1">The Recycling Waste Collection Service is scheduled to be collected on 22/12/2026</div>
<div class="Dom2">The Domestic Waste Collection Service is scheduled to be collected on 29/12/2026</div>
<div class="Rec2">The Recycling Waste Collection Service is scheduled to be collected on 05/01/2027</div>
<div class="Dom3">The Domestic Waste Collection Service is scheduled to be collected on 12/01/2027</div>
</form></html>`;

describe('Gosport parsing', () => {
  it('reads the form action and hidden fields', () => {
    const form = readGosportForm(gosportPage(null));
    expect(form.action).toBe(
      'https://www.gosport.gov.uk/apiserver/formsservice/http/processsubmission?pageSessionId=ps1&fsid=s1&fsn=n1',
    );
    expect(form.fields[`${F}_NONCE`]).toBe('n1');
    expect(form.fields).not.toHaveProperty(`${F}_FORMACTION_NEXT`);
  });

  it('throws when the form is missing', () => {
    expect(() => readGosportForm('<html>nothing here</html>')).toThrow(/form missing/);
  });

  it('turns RSARRAY rows into addresses, skipping the placeholder and duplicates', () => {
    const vars = readGosportVariables(gosportPage(GOSPORT_VARS));
    expect(parseGosportAddresses(vars, PC)).toEqual([
      { uprn: '90000001', display: '1 EXAMPLE ROAD, TESTTOWN', postcode: PC },
      { uprn: '90000002', display: '2 EXAMPLE ROAD, TESTTOWN', postcode: PC },
    ]);
  });

  it('returns [] when the search found nothing', () => {
    expect(parseGosportAddresses({ RSARRAY: { value: [] } }, PC)).toEqual([]);
  });

  it('keeps upcoming collections only and works out frequency', () => {
    const out = parseGosportCollections(GOSPORT_RESULT, NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.frequency])).toEqual([
      ['2026-12-22', 'recycling', 'fortnightly'],
      ['2026-12-29', 'general', 'fortnightly'],
      ['2027-01-05', 'recycling', 'fortnightly'],
      ['2027-01-12', 'general', 'fortnightly'],
    ]);
    expect(out[0].notes).toBe('Recycling Waste collection');
  });

  it('throws on an unexpected result page', () => {
    expect(() => parseGosportCollections('<html>Service unavailable</html>', NOW)).toThrow(/unexpected/);
  });
});

describe('gosportAdapter', () => {
  function stubGosport() {
    const posts: URLSearchParams[] = [];
    const fn = stubFetch((url, init) => {
      if (init?.method === 'POST') {
        const body = bodyOf(init);
        posts.push(body);
        const next = body.get(`${F}_FORMACTION_NEXT`) === `${F}_PAGE1_FIELD9` ? '?view=result' : '?view=search';
        return new Response(null, {
          status: 302,
          headers: { location: `/refuserecyclingdays${next}`, 'set-cookie': 'sess=abc; path=/' },
        });
      }
      if (url.endsWith('view=result')) return html(GOSPORT_RESULT);
      if (url.endsWith('view=search')) return html(gosportPage(GOSPORT_VARS));
      return html(gosportPage(null), { 'set-cookie': 'first=1; path=/' });
    });
    return { fn, posts };
  }

  it('searches the postcode and lists addresses', async () => {
    const { fn, posts } = stubGosport();
    const out = await gosportAdapter.lookupAddresses('zz11zz');
    expect(out.map((a) => a.uprn)).toEqual(['90000001', '90000002']);
    expect(posts[0].get(`${F}_PAGE1_POSTCODE`)).toBe(PC);
    expect(posts[0].get(`${F}_NONCE`)).toBe('n1');
    const followUp = fn.mock.calls[2][1] as RequestInit;
    expect((followUp.headers as Record<string, string>).Cookie).toContain('sess=abc');
  });

  it('selects the property and reads its schedule', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const { posts } = stubGosport();
    const out = await gosportAdapter.getCollections({ uprn: '90000002', display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
    const select = posts[1];
    expect(select.get(`${F}_PAGE1_PROPERTY`)).toBe('90000002');
    const vars = JSON.parse(Buffer.from(select.get(`${F}_VARIABLES`) ?? '', 'base64').toString());
    expect(vars.SEARCHUPRN.value).toBe('90000002');
  });

  it('throws when the reference is no longer offered', async () => {
    stubGosport();
    await expect(
      gosportAdapter.getCollections({ uprn: '90000009', display: 'x', postcode: PC }),
    ).rejects.toThrow(/no longer offered/);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(gosportAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on a server error', async () => {
    stubFetch(() => new Response('oops', { status: 500 }));
    await expect(gosportAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 500/);
  });
});

// ── Torbay ──────────────────────────────────────────────────────────────────

function torbayRow(cls: string, date: string, service: string) {
  return `<div class="row fs-4 mb-2 pb-2 border-bottom resirow row-cols-auto"><div class="col ${cls}"><i class="fa-solid fa-trash-can"></i></div><div style="width:360px;" class="col">${date}</div><div class="col">${service}</div></div>`;
}

const TORBAY_RESULT = `<div class="ss_confPanel"><div>Upcoming collections for: 1 Example Road, Testtown, ${PC}</div>
<div class="row"><div class="col"><div id="resiCollectionDetails" class=" resicollections">${[
  torbayRow('Domestic', 'Tuesday 08 December 2026', 'Domestic Collection Service'),
  torbayRow('Domestic', 'Tuesday 22 December 2026', 'Domestic Collection Service'),
  torbayRow('Recycling', 'Tuesday 22 December 2026', 'Recycling Collection Service'),
  torbayRow('Recycling', 'Wednesday 30 December 2026', 'Recycling Collection Service'),
  torbayRow('Domestic', 'Tuesday 05 January 2027', 'Domestic Collection Service'),
].join('')}</div></div></div></div>`;

const TORBAY_FORM = `<html><form id="edit-item" method="post">
<input name="__RequestVerificationToken" type="hidden" value="tok" />
<input name="FormGuid" type="hidden" value="guid-1" />
<input name="FF1168" type="hidden" value="" />
</form></html>`;

describe('Torbay', () => {
  it('shows the food caddy on the revised recycling date without extra appointments', () => {
    const visits = parseTorbayCollections(TORBAY_RESULT, NOW).filter(v=>v.date==='2026-12-30');
    expect(visits.map(v=>collectionLabel('E06000027',v))).toEqual(['Recycling and food waste']);
  });

  it('flags that schedule lookups submit the form', () => {
    expect(TORBAY_WRITES).toBe(true);
  });

  it('parses upcoming collections', () => {
    const out = parseTorbayCollections(TORBAY_RESULT, NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.frequency])).toEqual([
      ['2026-12-22', 'general', 'fortnightly'],
      ['2026-12-22', 'recycling', 'weekly'],
      ['2026-12-30', 'recycling', 'weekly'],
      ['2027-01-05', 'general', 'fortnightly'],
    ]);
    expect(out[0].notes).toBe('Domestic Collection Service');
  });

  it('returns [] for an empty list and throws on an unexpected page', () => {
    expect(parseTorbayCollections('<div>Upcoming collections for: x</div>', NOW)).toEqual([]);
    expect(() => parseTorbayCollections('<html>Error</html>', NOW)).toThrow(/unexpected/);
  });

  it('looks up addresses and fetches a schedule', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    stubFetch((url, init) => {
      if (url.endsWith('/core/addresslookup')) {
        expect(bodyOf(init).get('query')).toBe(PC);
        return new Response(JSON.stringify([{ Key: 'U90000001', Value: '1 Example Road' }]), { status: 200 });
      }
      if (url.endsWith('/renderform/Form')) {
        expect(bodyOf(init).get('FF1168')).toBe('U90000001');
        return html(TORBAY_RESULT);
      }
      return html(TORBAY_FORM, { 'set-cookie': 'af=1; path=/' });
    });
    const addrs = await torbayAdapter.lookupAddresses('ZZ11ZZ');
    expect(addrs).toEqual([{ uprn: '90000001', display: '1 Example Road', postcode: PC }]);
    expect(await torbayAdapter.getCollections(addrs[0])).toHaveLength(4);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(torbayAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Somerset ────────────────────────────────────────────────────────────────

const SOMERSET_BINS = {
  collectionDay: [
    { id: 1, binType: 'Rubbish Collection', binColor: '#52595F', description: '', collectionDay: '28-12-2026', isRescheduled: 'true' },
    { id: 2, binType: 'Food Recycling', binColor: '#0078BB', description: '', collectionDay: '24-12-2026' },
    { id: 2, binType: 'Recycling Collection', binColor: '#0078BB', description: '', collectionDay: '24-12-2026' },
    { id: 3, binType: 'Garden Waste', binColor: '#008000', description: '', collectionDay: '10-12-2026', followingDay: '07-01-2027' },
  ],
};

describe('Somerset', () => {
  it('parses addresses, skipping duplicates and bad rows', () => {
    const out = parseSomersetAddresses(
      { ADDRESS: [{ UPRN: 90000001, FULL_ADDRESS: '1  Example Road' }, { UPRN: 90000001, FULL_ADDRESS: 'dup' }, { UPRN: '', FULL_ADDRESS: 'x' }] },
      PC,
    );
    expect(out).toEqual([{ uprn: '90000001', display: '1 Example Road', postcode: PC }]);
    expect(parseSomersetAddresses({}, PC)).toEqual([]);
  });

  it('keeps food apart from recycling and drops past dates', () => {
    const out = parseSomersetCollections(SOMERSET_BINS, NOW);
    expect(out.map((c) => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-24', 'food', 'blue'],
      ['2026-12-24', 'recycling', 'blue'],
      ['2026-12-28', 'general', 'grey'],

    ]);
    expect(out.find((c) => c.bin_type === 'general')?.notes).toMatch(/rescheduled/);
    expect(out.some(c=>c.bin_type==='garden')).toBe(false);
  });

  it('moves definite closures before removing past dates and only once',()=>{
    const out=parseSomersetCollections({collectionDay:[
      {binType:'Rubbish Collection',collectionDay:'25-12-2026',followingDay:'28-12-2026'},
      {binType:'Food Recycling',collectionDay:'01-01-2027'},
      {binType:'Garden Waste',collectionDay:'09-01-2027',followingDay:'06-02-2027'},
    ]},new Date('2026-12-26'));
    expect(out.map(c=>c.date)).toEqual(['2026-12-28','2027-01-04','2027-01-09','2027-02-06']);
    expect(out[0].dateSource).toBe('holiday');
    expect(out[2].frequency).toBe('monthly');
  });

  it('sends encrypted requests and decrypts answers', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    stubFetch((url, init) => {
      const param = aesDecrypt(String((init?.headers as Record<string, string>).P_PARAMETER)) as Record<string, unknown>;
      expect(param.P_CLIENT_ID).toBe(129);
      if (url.endsWith('kmbd/address')) {
        expect(param.P_POSTCODE).toBe(PC);
        return new Response(aesEncrypt({ ADDRESS: [{ UPRN: 90000001, FULL_ADDRESS: '1 Example Road' }] }), { status: 200 });
      }
      expect(param.P_UPRN).toBe(90000001);
      return new Response(aesEncrypt(SOMERSET_BINS), { status: 200 });
    });
    const addrs = await somersetAdapter.lookupAddresses('zz11zz');
    expect(addrs).toHaveLength(1);
    expect(await somersetAdapter.getCollections(addrs[0])).toHaveLength(3);
  });

  it('throws on a non-encrypted answer', async () => {
    stubFetch(() => new Response('<html>maintenance</html>', { status: 200 }));
    await expect(somersetAdapter.getCollections({ uprn: '90000001', display: 'x', postcode: PC })).rejects.toThrow(
      /unexpected response/,
    );
  });

  it('rejects a 403 on the address lookup', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(somersetAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
