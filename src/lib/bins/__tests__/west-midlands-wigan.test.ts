// Synthetic tests for the Wolverhampton and Wigan adapters. fetch is faked;
// nothing leaves the process. All addresses, IDs and postcodes are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseWolverhamptonCollections,
  parseWolverhamptonDate,
  wolverhamptonAdapter,
} from '../adapters/wolverhampton';
import { findOptionValue, parseMyAreaHtml, wiganAdapter } from '../adapters/wigan';

const PC = 'ZZ1 1ZZ';

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── Wolverhampton ────────────────────────────────────────────────────────────

function wolvResultsPage(cols: string): string {
  return `<html><body>
    <div class="jumbotron jumbotron-fluid"><div class="container">
      <h2 class="display-4">Bin collection days</h2>
      <div class="row">${cols}</div>
      <p><a href="/calendar-page?uprn=1">View the calendar</a></p>
    </div></div>
    <div class="row councillors-information"><div class="col-md-12"><h2>My Councillors</h2></div>
      <div class="col-md-4"><h3>A Councillor</h3><h4>January 05</h4></div>
    </div></body></html>`;
}

const wolvCol = (name: string, date: string) =>
  `<div class="col-md-3"><h3>${name}</h3><h4>Day: Wednesday</h4><h4>${date}</h4></div>`;

describe('Wolverhampton', () => {
  const today = new Date(2030, 11, 17); // 17 Dec 2030

  it('parses bare "Month DD" dates, rolling into next year when needed', () => {
    expect(parseWolverhamptonDate('December 23', today)).toBe('2030-12-23');
    expect(parseWolverhamptonDate('January 06', today)).toBe('2031-01-06');
    expect(parseWolverhamptonDate('December 17', today)).toBe('2030-12-17');
    expect(parseWolverhamptonDate('Next date: May 14, 2031', today)).toBe('2031-05-14');
    expect(parseWolverhamptonDate('Day: Wednesday', today)).toBeNull();
  });

  it('reads the col-md-3 service blocks and ignores the councillor section', () => {
    const html = wolvResultsPage(
      wolvCol('Recycling Waste', 'December 23') +
      wolvCol('Food Waste', 'December 23') +
      wolvCol('General Waste', 'December 30') +
      wolvCol('Garden Waste', 'March 03'),
    );
    const out = parseWolverhamptonCollections(html, today);
    expect(out.map(c => [c.bin_type, c.date])).toEqual(
      expect.arrayContaining([
        ['recycling', '2030-12-23'],
        ['food', '2030-12-23'],
        ['general', '2030-12-30'],
        ['garden', '2031-03-03'],
      ]),
    );
    expect(out).toHaveLength(4);
  });

  it('still reads the older col-md-4 "Next date:" layout', () => {
    const html = wolvResultsPage(
      '<div class="col-md-4"><h3>General Waste</h3><h4>Next date: January 08, 2031</h4></div>',
    );
    const out = parseWolverhamptonCollections(html, today);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ bin_type: 'general', date: '2031-01-08' });
  });

  it('returns nothing for a "no data available" page', () => {
    const html = `<div class="jumbotron jumbotron-fluid"><div class="container">
      <p>Currently there is no data available for the postcode that you entered.</p></div></div>
      <div class="row councillors-information"></div>`;
    expect(parseWolverhamptonCollections(html, today)).toEqual([]);
  });

  it('runs the address lookup and collection fetch end to end', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('ajax_form=1')) {
        return Response.json([
          { command: 'update_build_id', new: 'form-new' },
          { command: 'insert', data: '<select data-drupal-selector="edit-uprn" id="edit-uprn" name="uprn">' +
            '<option value="111">1 Example Street</option><option value="222">2 Example Street</option></select>' },
        ]);
      }
      if (url.endsWith('/waste-and-recycling/bin-collection-dates')) {
        return new Response(
          '<input name="form_build_id" value="form-a"/><input name="form_build_id" value="form-b"/>',
          { headers: { 'set-cookie': 'SESS=abc; path=/' } },
        );
      }
      if (url.includes('/find-my-nearest/')) {
        const nextYear = new Date().getFullYear() + 1;
        return new Response(wolvResultsPage(wolvCol('General Waste', `January 05, ${nextYear}`)));
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const addrs = await wolverhamptonAdapter.lookupAddresses(PC);
    expect(addrs.map(a => a.uprn)).toEqual(['111', '222']);
    const cols = await wolverhamptonAdapter.getCollections(addrs[1]);
    expect(cols).toHaveLength(1);
    expect(cols[0].bin_type).toBe('general');
    const colUrl = fetchMock.mock.calls.map(c => String(c[0])).find(u => u.includes('/find-my-nearest/'));
    expect(colUrl).toContain('/find-my-nearest/ZZ1%201ZZ/222');
  });
});

// ── Wigan ────────────────────────────────────────────────────────────────────

const TOKENS = (n: number) =>
  `<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="vs${n}" />` +
  `<input type="hidden" name="__VIEWSTATEGENERATOR" id="__VIEWSTATEGENERATOR" value="gen${n}" />` +
  `<input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="ev${n}" />`;

const wiganBin = (colour: string, day: string, mon: string, yr: string) =>
  `<div id="ContentPlaceHolder1_${colour}BinContainer" class="dragbox BinsRecycling ${colour}Bin">
     <h2>${colour} Bin</h2>
     <div class=x><div class='dateWrapper'><h3>Next Collection</h3><div class='dateWrapper-next'>
       <span class='bin-day'>Thursday</span><span class='bin-date'><span class='bin-date-number'>${day}</span>
       <span class='bin-date-indicator'>th</span></span><span class='date-month-year'>
       <span class='bin-date-month'>${mon}</span><span class='bin-date-year'>${yr}</span></span></div></div></div>
     <div><h3 class='lastCollHeader'>Last Collection</h3><span class='bin-lastcollection'>01 January 2020</span></div>
   </div>`;

function myAreaPage(bins: string): string {
  return `<div id="ContentPlaceHolder1_pnlAreaDetails"><ul class="column"><li class="item">
    ${bins}
    <div id="ContentPlaceHolder1_BinActions" class="dragbox BinActions"></div>
  </li></ul></div>`;
}

describe('Wigan', () => {
  it('parses single-quoted date spans, including the last container before BinActions', () => {
    const html = myAreaPage(
      wiganBin('Black', '24', 'Dec', '2030') +
      wiganBin('Brown', '31', 'Dec', '2030') +
      wiganBin('Blue', '18', 'Dec', '2030'),
    );
    const out = parseMyAreaHtml(html, new Date(Date.UTC(2030, 11, 17)));
    expect(out.map(c => c.date).sort()).toEqual(['2030-12-18', '2030-12-24', '2030-12-31']);
  });

  it('returns nothing for a property with no calendar data', () => {
    const html = myAreaPage(
      `<div id="ContentPlaceHolder1_BlackBinContainer" class="dragbox BinsRecycling BlackBin">
        <h2>Black Bin</h2><p>There is no calendar data available for this property.</p></div>`,
    );
    expect(parseMyAreaHtml(html, new Date(Date.UTC(2030, 11, 17)))).toEqual([]);
  });

  it('finds the exact option value for a UPRN in either format', () => {
    expect(findOptionValue('<option value="000000000123">x</option>', '123')).toBe('000000000123');
    expect(findOptionValue('<option value="UPRN123">x</option>', '000000000123')).toBe('UPRN123');
    expect(findOptionValue('<select></select>', '123')).toBe('000000000123');
  });

  it('echoes the bare zero-padded option value back when selecting an address', async () => {
    const yr = String(new Date().getFullYear() + 1);
    const bodies: string[] = [];
    const fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      bodies.push(body);
      if (!init?.method || init.method === 'GET') {
        return new Response(`<form action="./Search.aspx">${TOKENS(1)}</form>`, {
          headers: { 'set-cookie': 'ASP.NET_SessionId=s1; path=/' },
        });
      }
      const p = new URLSearchParams(body);
      if (p.get('ctl00$ContentPlaceHolder1$btnPostcodeSearch')) {
        return new Response(`<form>${TOKENS(2)}<select name="ctl00$ContentPlaceHolder1$lstAddresses">
          <option value="">Please select</option>
          <option value="000000000111">1 Example Street</option>
          <option value="000000000222">2 Example Street</option></select></form>`);
      }
      const sel = p.get('ctl00$ContentPlaceHolder1$lstAddresses');
      if (sel === '000000000222' && p.get('__VIEWSTATE') === 'vs2') {
        return new Response(myAreaPage(wiganBin('Black', '05', 'Jan', yr) + wiganBin('Blue', '12', 'Jan', yr)));
      }
      return new Response('error', { status: 500 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const addrs = await wiganAdapter.lookupAddresses(PC);
    expect(addrs.map(a => a.display)).toEqual(['1 Example Street', '2 Example Street']);
    const cols = await wiganAdapter.getCollections(addrs[1]);
    expect(cols.map(c => c.date).sort()).toEqual([`${yr}-01-05`, `${yr}-01-12`]);
    expect(bodies.some(b => b.includes('UPRN'))).toBe(false);
  });
});
