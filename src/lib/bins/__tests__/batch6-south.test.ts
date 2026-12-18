// Synthetic tests for the batch 6 south adapters: New Forest, Cherwell,
// East Devon and Teignbridge. fetch is faked; nothing leaves the process.
// Postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LookupBlockedError } from '../parsing';
import { eastDevonAdapter, parseEastDevonCalendar } from '../adapters/east-devon';
import { parseTeignbridgeCollections, teignbridgeAdapter } from '../adapters/teignbridge';
import { cherwellAdapter, parseCherwellResults } from '../adapters/cherwell';
import {
  newForestAdapter,
  parseNewForestCollections,
  parseNewForestDate,
  readEbaseForm,
} from '../adapters/new-forest';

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

function stubForbidden() {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
}

// ── East Devon ───────────────────────────────────────────────────────────────

const ED_FINDER = [
  { label: '1 Example Road, Testville, ZZ1 1ZZ', UPRN: '900000001', Results: '<h2>x</h2>' },
  { label: '2 Example Road, Testville, ZZ1 1ZZ', UPRN: '900000002', Results: '<h2>x</h2>' },
];

const ED_CALENDAR = `<article><ol class="nonumbers news collections">
<li class="eventmonth" id="monthnumber1"><h2>December 2026</h2></li>
<li><span class="collectiondate regular-collection">15 Tuesday</span><span class="foodandrecycling"><span class="collection-recycling">Recycling and food waste</span></span></li>
<li><span class="collectiondate regular-collection">22 Tuesday</span><span class="foodandrecycling"><span class="container recyclingcontainer">&nbsp;</span><span class="collection-recycling">Recycling and food waste</span></span><span class="filler-rubbish">&nbsp;</span></li>
<li><span class="collectiondate regular-collection">30 Wednesday</span><span class="filler-foodandrecycling"></span><span class="garden"><span class="collection-garden">Green waste</span></span></li>
<li class="eventmonth" id="monthnumber2"><h2>January 2027</h2></li>
<li><span class="collectiondate bankholiday-change">7 Thursday</span><span class="rubbish"><span class="collection-rubbish">Rubbish</span></span></li>
</ol></article>`;

describe('East Devon', () => {
  it('parses the calendar, splitting recycling and food and dropping past days', () => {
    const out = parseEastDevonCalendar(ED_CALENDAR, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'recycling'],
      ['2026-12-22', 'food'],
      ['2026-12-30', 'garden'],
      ['2027-01-07', 'general'],
    ]);
  });

  it('looks up addresses and skips the "No results" row', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      expect(String(url)).toContain('/repositories/hidden-pages/address-finder/');
      expect(new URL(String(url)).searchParams.get('term')).toBe(PC);
      return new Response(JSON.stringify(ED_FINDER), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await eastDevonAdapter.lookupAddresses('zz1 1zz');
    expect(out.map(a => a.uprn)).toEqual(['900000001', '900000002']);

    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify([{ label: 'No results', Results: '<p>none</p>' }]), { status: 200 })));
    expect(await eastDevonAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('fetches the calendar by UPRN', async () => {
    freezeTime();
    const fetchMock = vi.fn(async (url: string | URL) => {
      expect(String(url)).toContain('future-collections-calendar/?UPRN=900000001');
      return new Response(ED_CALENDAR, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await eastDevonAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(4);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubForbidden();
    await expect(eastDevonAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Teignbridge ──────────────────────────────────────────────────────────────

const TB_FRAGMENT = `<h2 class="findOutH2" id="bfAddr">x</h2>
<h3 class="binCollectionH3">15 December 2026
<span class="binDayDescriptor">Tuesday</span></h3>
<div class="binInfoContainer"><div class="binInfoLine"><span class="binImg"></span> Refuse - black bin</div></div>
<h3 class="binCollectionH3">22 December 2026
<span class="binDayDescriptor">Tuesday</span></h3>
<div class="binInfoContainer">
<div class="binInfoLine"><span class="binImg"><a href="/foodwaste"><img title="Food waste container" /></a></span> Food waste container</div>
<div class="binInfoLine"><span class="binImg"><a href="/blackbox"><img title="Black box" /></span></a> Black box</div>
<div class="binInfoLine"><span class="binImg"><a href="/greenbox"><img title="Green box" /></span></a> Green box</div>
<div class="binInfoLine"><span class="binImg"><a href="/papersack"><img title="Sack for paper" /></span></a> Sack for paper</div>
<div class="binInfoLine"><span class="binImg"></span> Garden waste - green bin</div>
<div class="binInfoLine"><span class="binImg"></span> Communal cans</div>
</div>
<h3 class="binCollectionH3">31 December 2026
<span class="binDayDescriptor">Thursday</span></h3>
<div class="binInfoContainer"><div class="binInfoLine"><span class="binImg"></span> Refuse - black bin</div></div>`;

describe('Teignbridge', () => {
  it('merges same-day recycling containers and drops past days', () => {
    const out = parseTeignbridgeCollections(TB_FRAGMENT, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'food'],
      ['2026-12-22', 'recycling'],
      ['2026-12-22', 'garden'],
      ['2026-12-31', 'general'],
    ]);
    const rec = out.find(c => c.bin_type === 'recycling')!;
    expect(rec.notes).toBe('Black box, Green box, Sack for paper, Communal cans');
    expect(out.find(c => c.bin_type === 'general')!.colour).toBe('black');
  });

  it('uses the address finder then the collections fragment', async () => {
    freezeTime();
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      urls.push(String(url));
      if (String(url).includes('address-finder')) {
        return new Response(JSON.stringify(ED_FINDER), { status: 200 });
      }
      return new Response(TB_FRAGMENT, { status: 200 });
    }));
    const addresses = await teignbridgeAdapter.lookupAddresses(PC);
    expect(addresses).toHaveLength(2);
    const out = await teignbridgeAdapter.getCollections(addresses[0]);
    expect(out).toHaveLength(4);
    expect(urls[0]).toContain('www.teignbridge.gov.uk/repositories/hidden-pages/address-finder/');
    expect(new URL(urls[1]).searchParams.get('uprn')).toBe('900000001');
  });

  it('rejects a 403 on the address lookup', async () => {
    stubForbidden();
    await expect(teignbridgeAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on an unexpected collections response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<p>oops</p>', { status: 200 })));
    await expect(teignbridgeAdapter.getCollections({ uprn: '1', display: 'x', postcode: PC }))
      .rejects.toThrow(/unexpected/);
  });
});

// ── Cherwell ─────────────────────────────────────────────────────────────────

function cherwellTask(name: string, date: string) {
  return `<li class="list__item"><div class="boxed">
<h3 class="bin-collection-tasks__heading"><span class="visually-hidden">Your next </span>${name}<span class="visually-hidden"> collection</span></h3>
<div class="bin-collection-tasks__content"><p class="bin-collection-tasks__day">Friday</p>
<p class="bin-collection-tasks__date">${date}</p></div></div></li>`;
}

const CH_PAGE = `<ul><li class="nav">Home</li></ul><div class="bin-collection-results">
<ul class="list bin-collection-tasks">
${cherwellTask('Green Bin', '18th December')}
${cherwellTask('Brown Bin', '25th December')}
${cherwellTask('Blue Bin', '1st January')}
</ul></div>`;

describe('Cherwell', () => {
  it('parses next collections, inferring the year', () => {
    const out = parseCherwellResults(CH_PAGE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'general', 'green'],
      ['2026-12-25', 'garden', 'brown'],
      ['2027-01-01', 'recycling', 'blue'],
    ]);
  });

  it('posts the postcode and drops the null-UPRN row', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      expect(new URLSearchParams(String(init?.body)).get('postcode')).toBe(PC);
      return new Response(JSON.stringify([
        { uprn: '900000001', label: '1 Example Road' },
        { uprn: '900000002', label: '2 Example Road' },
      ]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    expect((await cherwellAdapter.lookupAddresses(PC)).map(a => a.uprn)).toEqual(['900000001', '900000002']);

    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify([{ uprn: null, label: '' }]), { status: 200 })));
    expect(await cherwellAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('fetches the results page by UPRN', async () => {
    freezeTime();
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      expect(String(url)).toBe('https://forms.cherwell.gov.uk/myaccount?uprn=900000001');
      return new Response(CH_PAGE, { status: 200 });
    }));
    const out = await cherwellAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
  });

  it('returns [] for a property with no collection information', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response('<div id="content"><p>We have no collection information for this property.</p></div>', { status: 200 })));
    expect(await cherwellAdapter.getCollections({ uprn: '900000001', display: 'x', postcode: PC })).toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubForbidden();
    await expect(cherwellAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── New Forest ───────────────────────────────────────────────────────────────

const NF_HIDDEN = `
<input type="hidden" name="formid" value="/Forms/FIND_MY_BIN_BAR">
<input type="hidden" name="ebs" value="2_1">
<input data-ebv-type="eb.FakeInputAction" data-ebv-value="T" type="hidden" name="PAGE:S.h" value="">
<input type="hidden" name="pageSeq" value="1">`;

const NF_START = `<form action="FIND_MY_BIN_BAR.eb?ebz=2_1" method="post" name="RW" novalidate>${NF_HIDDEN}
<input id="pc" type="text" name="CTRL:abc:_:A" size="30" maxlength="10">
<input data-ebv-value="X" type="hidden" name="CTRL:abc:_:B.h">
<input type="submit" name="CTRL:btn1:_" value="Submit"></form>`;

const NF_ADDRESSES = `<form action="FIND_MY_BIN_BAR.eb?ebz=2_2" method="post" name="RW" novalidate>${NF_HIDDEN}
<input id="pc" type="text" name="CTRL:abc:_:A" value="${PC}">
<select id="sel" title="Address" name="CTRL:sel:_:A"><option value="">Select an address</option>
<option value="900000001">1 EXAMPLE ROAD, TESTVILLE</option><option value="900000002">2 EXAMPLE ROAD, TESTVILLE</option></select>
<input data-ebv-value="X" type="hidden" name="CTRL:sel:_:B.h">
<input type="submit" name="CTRL:btn2:_" value="Submit">
<input type="submit" name="CTRL:btn3:_" value="Select another address"></form>`;

function nfCard(container: string, date: string, text: string) {
  return `<div class="eb-x-repeaterRow CTID-x-0 ">
<div class="form-group"><label class="ebDisplayNone " for="a">Container type</label><div class="ed">
<div id="a" class="EditorInput ">${container}</div></div></div>
<div class="form-group"><label class="ebDisplayNone " for="b">Collection date</label><div class="ed">
<div id="b" class="EditorInput ">${date}</div></div></div>
<div class="form-group"><label class="ebDisplayNone " for="c">Schedule Text</label><div class="ed">
<div id="c" class="EditorInput ">${text}</div></div></div></div>`;
}

function nfRow(date: string, container: string) {
  return `<tr class="CTID-t-_-R-0 eb-t-tableRow eb-t-tableRow ">
<td data-eb-colheader="Collection date"><div class="ed"><div id="d" class="eb-t-tableContentData eb-d-EditorInput ebDisplayInlineBlock ">${date}</div></div></td>
<td data-eb-colheader="Container type"><div class="ed"><div id="e" class="eb-t-tableContentData eb-e-EditorInput ebDisplayInlineBlock ">${container}</div></div></td></tr>`;
}

const NF_SCHEDULE = `<form action="FIND_MY_BIN_BAR.eb?ebz=2_3" method="post" name="RW"></form>
<span>Upcoming collection dates</span>
${nfCard('Food 23L', 'Tuesday December 22, 2026', 'Brown food recycling caddy (weekly)')}
${nfCard('General 180L', 'Wednesday December 30, 2026', 'Black-lid rubbish bin (fortnightly)')}
${nfCard('Glass Box', 'Wednesday January 6, 2027', 'Glass box (4 weekly)')}
<h2>Future collections</h2><table><tbody>
${nfRow('Tuesday December 15, 2026', 'General 180L')}
${nfRow('Tuesday December 22, 2026', 'Food 23L')}
${nfRow('Wednesday December 30, 2026', 'General 180L')}
${nfRow('Wednesday January 6, 2027', 'Glass Box')}
</tbody></table>`;

describe('New Forest', () => {
  it('parses Ebase dates', () => {
    expect(parseNewForestDate('Tuesday December 22, 2026')).toBe('2026-12-22');
    expect(parseNewForestDate('Monday February 30, 2027')).toBeNull();
  });

  it('reads form fields, leaving out fake actions and buttons', () => {
    const form = readEbaseForm(NF_START, 'https://forms.newforest.gov.uk/ufs/FIND_MY_BIN_BAR.eb');
    expect(form.action).toBe('https://forms.newforest.gov.uk/ufs/FIND_MY_BIN_BAR.eb?ebz=2_1');
    expect(form.fields.has('PAGE:S.h')).toBe(false);
    expect(form.fields.has('CTRL:abc:_:B.h')).toBe(false);
    expect(form.fields.has('CTRL:btn1:_')).toBe(false);
    expect(form.fields.get('ebs')).toBe('2_1');
  });

  it('parses the schedule table with the card descriptions', () => {
    const out = parseNewForestCollections(NF_SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-22', 'food', 'brown', 'weekly'],
      ['2026-12-30', 'general', 'black', 'fortnightly'],
      ['2027-01-06', 'glass', 'unknown', 'unknown'],
    ]);
    expect(out[1].notes).toBe('Black-lid rubbish bin');
  });

  function stubEbase() {
    const posts: URLSearchParams[] = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if ((init?.method ?? 'GET') === 'GET') {
        if (!url.includes('ebz')) {
          return new Response(NF_START, { status: 200, headers: { 'set-cookie': 'JSESSIONID=abc; Path=/ufs' } });
        }
      }
      const body = new URLSearchParams(String(init?.body));
      posts.push(body);
      const cookie = (init?.headers as Record<string, string>).Cookie;
      expect(cookie).toContain('JSESSIONID=abc');
      if (body.has('CTRL:btn2:_')) return new Response(NF_SCHEDULE, { status: 200 });
      return new Response(NF_ADDRESSES, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return posts;
  }

  it('searches a postcode and lists the addresses', async () => {
    const posts = stubEbase();
    const out = await newForestAdapter.lookupAddresses(PC);
    expect(out.map(a => [a.uprn, a.display])).toEqual([
      ['900000001', '1 EXAMPLE ROAD, TESTVILLE'],
      ['900000002', '2 EXAMPLE ROAD, TESTVILLE'],
    ]);
    expect(posts[0].get('CTRL:abc:_:A')).toBe(PC);
    expect(posts[0].get('CTRL:btn1:_')).toBe('Submit');
  });

  it('selects the address and returns upcoming collections', async () => {
    freezeTime();
    const posts = stubEbase();
    const out = await newForestAdapter.getCollections({ uprn: '900000002', display: 'x', postcode: PC });
    expect(out).toHaveLength(3);
    expect(posts[1].get('CTRL:sel:_:A')).toBe('900000002');
    expect(posts[1].has('CTRL:btn3:_')).toBe(false);
  });

  it('returns [] for an unknown postcode', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_u: string | URL, init?: RequestInit) =>
      new Response(
        init?.method === 'POST'
          ? `${NF_START}<p>Postcode does not exist. Please ensure postcode is entered including space</p>`
          : NF_START,
        { status: 200 },
      )));
    expect(await newForestAdapter.lookupAddresses(PC)).toEqual([]);
  });

  it('rejects a 403 on the address lookup', async () => {
    stubForbidden();
    await expect(newForestAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
