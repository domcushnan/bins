import { describe, expect, it } from 'vitest';
import {
  mergeCookies,
  parseAddressHtml,
  parseCollectionHtml,
} from '../adapters/barnsley';

function withSetCookies(cookies: string[]): Response {
  const headers = new Headers();
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 200, headers });
}

describe('barnsley mergeCookies', () => {
  it('keeps the session cookie when a later response only sets antiforgery', () => {
    const first = mergeCookies('', withSetCookies([
      '.AspNetCore.Session=sess123; path=/; samesite=lax; httponly',
      'ARRAffinity=aff456; Path=/; HttpOnly; Secure',
    ]));
    const second = mergeCookies(first, withSetCookies([
      '.AspNetCore.Antiforgery.abc=anti789; path=/; samesite=strict; httponly',
    ]));
    expect(second).toContain('.AspNetCore.Session=sess123');
    expect(second).toContain('ARRAffinity=aff456');
    expect(second).toContain('.AspNetCore.Antiforgery.abc=anti789');
  });

  it('replaces a cookie value that the server re-issues', () => {
    const merged = mergeCookies('A=1; B=2', withSetCookies(['B=3; path=/']));
    expect(merged).toBe('A=1; B=3');
  });
});

describe('barnsley parsers', () => {
  it('reads the address dropdown', () => {
    const html = `
      <select class="fill select js-address-select" id="person1-address-results" name="personInfo.person1.UPRN">
        <option value="">3 addresses found</option>
        <option selected="selected" value="">Please select</option>
        <option value="100000000001">1, EXAMPLE STREET, EXAMPLETOWN</option>
        <option value="100000000002">2, EXAMPLE STREET, EXAMPLETOWN</option>
      </select>`;
    const out = parseAddressHtml(html, 'ZZ1 1ZZ');
    expect(out).toEqual([
      { uprn: '100000000001', display: '1, EXAMPLE STREET, EXAMPLETOWN', postcode: 'ZZ1 1ZZ' },
      { uprn: '100000000002', display: '2, EXAMPLE STREET, EXAMPLETOWN', postcode: 'ZZ1 1ZZ' },
    ]);
  });

  it('reads the next collection and the schedule table, mapping colour-only labels', () => {
    const html = `
      <fieldset>
        <legend>Collection details</legend>
        <div class="highlight-content">
          <p>Your next bin collection</p>
          <p><em class="ui-bin-next-date">Friday, December 18, 2026</em></p>
          <p class="ui-bin-next-type"> Grey</p>
        </div>
      </fieldset>
      <fieldset>
        <table class="table table--light">
          <thead><tr><th>Collection date</th><th>Bin type</th></tr></thead>
          <tbody>
            <tr><td> Tuesday, December 29, 2026 </td><td> Blue </td></tr>
            <tr><td> Friday, January 8, 2027 </td><td> Brown </td></tr>
            <tr><td> Monday, January 11, 2027 </td><td> Green </td></tr>
          </tbody>
        </table>
      </fieldset>`;
    const out = parseCollectionHtml(html);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual([
      ['2026-12-18', 'general', 'grey'],
      ['2026-12-29', 'recycling', 'blue'],
      ['2027-01-08', 'recycling', 'brown'],
      ['2027-01-11', 'garden', 'green'],
    ]);
  });
});
