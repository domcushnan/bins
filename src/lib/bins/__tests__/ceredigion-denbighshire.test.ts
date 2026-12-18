// Synthetic tests for the Ceredigion (Ebase form over plain HTTP) and
// Denbighshire (CSRF JSON API) adapters. fetch is faked; nothing leaves the
// process. All addresses, IDs and postcodes are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ceredigionAdapter, parseEbaseForm, parseResultsHtml } from '../adapters/ceredigion';
import { denbighshireAdapter } from '../adapters/denbighshire';

const PC = 'ZZ1 1ZZ';

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── Ceredigion ───────────────────────────────────────────────────────────────

const EB = 'https://forms.ceredigion.gov.uk/ebase/';

function shell(inner: string, pageSeq: number): string {
  return `<html><body><form action="REFUSE_ROUTES.eb?ebz=1_123" method="post" name="RW">
    <input type="hidden" name="formid" value="/Forms/REFUSE_ROUTES">
    <input type="hidden" name="ebs" value="1_123">
    <input type="hidden" name="pageSeq" value="${pageSeq}">
    ${inner}
  </form></body></html>`;
}

const searchPage = shell(`
  <input data-ebv-desc="Postcode" type="text" name="CTRL:pc:_:A" value="">
  <input type="submit" name="CTRL:find:_" value="Find Address">
  <input type="checkbox" name="CTRL:rem:_:A" value="Y">`, 1);

const selectPage = shell(`
  <input data-ebv-value="X" type="hidden" name="CTRL:sel:_:B.h">
  <select data-ebv-desc="Select Address" data-ebv-changeaction="CTRL:sel:_:B.h" name="CTRL:sel:_:A">
    <option selected="selected" value="">Please select an address</option>
    <option value="0">1 Example Street, Testville</option>
    <option value="1">2 Example Street, Testville</option>
  </select>`, 2);

const nextPage = shell(`<input type="submit" name="CTRL:next:_" value="Next">`, 3);

const resultsPage = shell(`
  <div class="mb-3 eb-AAAA-panel ">
    <span class="h3">Weekly, every Monday </span><span><strong>Next collection:</strong> Monday 7th January</span></div>
  <div class="waste_image eb-B-panel "><img aria-label="Clear recycling bag" src="clear.png"><span>Clear Recycling Bag</span></div>
  <div class="waste_image eb-C-panel "><img aria-label="Food" src="food.png"><span>Food Waste</span></div>
  </div></div>
  <div class="mb-3 eb-DDDD-panel ">
    <span class="h2">Every 3 weeks</span><span><strong>Next collection:</strong> Monday 14th January</span></div>
  <div class="waste_image eb-E-panel "><img aria-label="Non-recyclable" src="nr.png"><span>Non-Recyclable Waste</span></div>
  <div class="waste_image eb-F-panel "><img aria-label="Glass" src="glass.png"><span>Glass Bottles and Jars</span></div>`, 4);

function stubEbase() {
  const posts: URLSearchParams[] = [];
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `${EB}ufsmain?formid=REFUSE_ROUTES`) {
      return new Response('', {
        status: 302,
        headers: { location: 'REFUSE_ROUTES.eb?Reset=false&ebd=0&ebz=1_123', 'set-cookie': 'JSESSIONID=abc; Path=/' },
      });
    }
    if (url.startsWith(`${EB}REFUSE_ROUTES.eb`) && (!init?.method || init.method === 'GET')) {
      return new Response(searchPage);
    }
    if (url === `${EB}REFUSE_ROUTES.eb?ebz=1_123` && init?.method === 'POST') {
      const body = new URLSearchParams(String(init.body));
      posts.push(body);
      const headers = new Headers(init.headers);
      if (headers.get('cookie') !== 'JSESSIONID=abc') return new Response('session expired', { status: 403 });
      if (body.has('CTRL:find:_')) return new Response(body.get('CTRL:pc:_:A') === PC ? selectPage : shell('', 2));
      if (body.get('CTRL:sel:_:B.h') === 'X') return new Response(nextPage);
      if (body.has('CTRL:next:_')) return new Response(resultsPage);
    }
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, posts };
}

describe('Ceredigion (Ebase over HTTP)', () => {
  it('reads the form fields, buttons and selects', () => {
    const form = parseEbaseForm(selectPage)!;
    expect(form.action).toBe('REFUSE_ROUTES.eb?ebz=1_123');
    expect(form.selects.get('Select Address')?.changeAction).toBe('CTRL:sel:_:B.h');
    expect(form.triggers.get('CTRL:sel:_:B.h')).toBe('X');
    expect(form.fields).toContainEqual(['CTRL:sel:_:A', '']);
  });

  it('looks addresses up by posting the postcode form', async () => {
    const { posts } = stubEbase();
    const addresses = await ceredigionAdapter.lookupAddresses('zz1  1zz');
    expect(addresses).toEqual([
      { uprn: '1 Example Street, Testville', display: '1 Example Street, Testville', postcode: PC },
      { uprn: '2 Example Street, Testville', display: '2 Example Street, Testville', postcode: PC },
    ]);
    expect(posts[0].get('CTRL:find:_')).toBe('Find Address');
    expect(posts[0].get('ebs')).toBe('1_123');
    // Unchecked checkboxes are not sent.
    expect(posts[0].has('CTRL:rem:_:A')).toBe(false);
  });

  it('returns no addresses when the postcode has none', async () => {
    stubEbase();
    expect(await ceredigionAdapter.lookupAddresses('ZZ9 9ZZ')).toEqual([]);
  });

  it('selects the address, presses Next and parses every schedule', async () => {
    const { posts } = stubEbase();
    const collections = await ceredigionAdapter.getCollections({
      uprn: '2 Example Street, Testville', display: '2 Example Street, Testville', postcode: PC,
    });
    expect(posts[1].get('CTRL:sel:_:A')).toBe('1');
    expect(collections.map(c => [c.bin_type, c.colour, c.frequency, c.date.slice(5)])).toEqual([
      ['recycling', 'clear', 'weekly', '01-07'],
      ['food', 'unknown', 'weekly', '01-07'],
      ['general', 'black', 'unknown', '01-14'],
      ['glass', 'unknown', 'unknown', '01-14'],
    ]);
  });

  it('returns nothing for an address that is not in the list', async () => {
    stubEbase();
    expect(await ceredigionAdapter.getCollections({ uprn: '99 Nowhere', display: '99 Nowhere', postcode: PC })).toEqual([]);
  });

  it('puts year-less dates in the right year', () => {
    const collections = parseResultsHtml(resultsPage, new Date('2029-12-20T12:00:00Z'));
    expect(collections[0].date).toBe('2030-01-07');
    expect(collections.at(-1)!.date).toBe('2030-01-14');
  });
});

// ── Denbighshire ─────────────────────────────────────────────────────────────

const API = 'https://refusecalendarapi.denbighshire.gov.uk';

function stubDenbighshire(opts: { spacedOnly?: boolean } = {}) {
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `${API}/Csrf/token`) return Response.json({ token: 'tok' });
    const token = new Headers(init?.headers).get('x-csrf-token');
    if (token !== 'tok') return new Response('unauthorised', { status: 401 });
    if (url.startsWith(`${API}/Calendar/addresses/`)) {
      const pc = decodeURIComponent(url.slice(`${API}/Calendar/addresses/`.length));
      const match = opts.spacedOnly ? pc === PC : pc === 'ZZ11ZZ';
      return Response.json(match ? [
        { uprn: 100000000001, address: '1 Example Street, Testville' },
        { uprn: '100000000002', address: '2 Example Street, Testville' },
      ] : []);
    }
    if (url === `${API}/Calendar/100000000001`) {
      return Response.json({
        uprn: '100000000001',
        refuseDate: '14/01/2030',
        recyclingDate: '07/01/2030',
        gardenDate: '',
        ahpDate: '',
        tradeDate: '',
        tradeRefuseDate: '15/01/2030',
        tradeRecyclingDate: '',
      });
    }
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Denbighshire (CSRF API)', () => {
  it('looks addresses up with the CSRF token', async () => {
    stubDenbighshire();
    expect(await denbighshireAdapter.lookupAddresses('zz1 1zz')).toEqual([
      { uprn: '100000000001', display: '1 Example Street, Testville', postcode: PC },
      { uprn: '100000000002', display: '2 Example Street, Testville', postcode: PC },
    ]);
  });

  it('falls back to the spaced postcode the council page sends', async () => {
    const fetchMock = stubDenbighshire({ spacedOnly: true });
    const addresses = await denbighshireAdapter.lookupAddresses(PC);
    expect(addresses).toHaveLength(2);
    expect(fetchMock.mock.calls.map(c => String(c[0]))).toContain(`${API}/Calendar/addresses/ZZ1%201ZZ`);
  });

  it('returns no addresses when the API has none', async () => {
    stubDenbighshire();
    expect(await denbighshireAdapter.lookupAddresses('ZZ9 9ZZ')).toEqual([]);
  });

  it('parses the calendar, skipping empty dates', async () => {
    stubDenbighshire();
    const collections = await denbighshireAdapter.getCollections({ uprn: '100000000001', display: '1 Example Street', postcode: PC });
    expect(collections.map(c => [c.bin_type, c.date])).toEqual([
      ['recycling', '2030-01-07'],
      ['general', '2030-01-14'],
    ]);
  });
});
