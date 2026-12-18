// The public Drupal form replaces its build ID after each postcode search.
// Repeat the search when the user chooses an address, keeping state in memory.
import { load } from 'cheerio';
import { dedupeCollections, inferBinType, inferColour, normalisePostcode, parseUkDate } from '../parsing';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';

export const ARGYLL_BUTE_GSS_CODE = 'S12000035';
const page = 'https://www.argyll-bute.gov.uk/rubbish-and-recycling/household-waste/bin-collection';

export function parseArgyllDates(html: string, now = new Date()) {
  const $ = load(html);
  const dates: BinCollection[] = [];
  $('table').each((_, table) => {
    const headers = $(table).find('th').map((_, el) => $(el).text().trim().toLowerCase()).get();
    if (headers[0] !== 'bin type' || headers[1] !== 'collection date') return;
    $(table).find('tr').each((_, tr) => {
      const cells = $(tr).find('td');
      const label = cells.eq(0).text().trim();
      const date = parseUkDate(cells.eq(1).text().trim().replace(/\s+/g, ' '), now);
      if (!date || !label) return;
      dates.push({ date, bin_type: /^general/i.test(label) ? 'general' : inferBinType(label),
        colour: inferColour(label), frequency: 'unknown', notes: label });
    });
  });
  return dedupeCollections(dates);
}

async function search(raw: string) {
  const postcode = normalisePostcode(raw);
  let cookie = '';
  async function visit(body?: URLSearchParams) {
    const res = await fetch(page, {
      method: body ? 'POST' : 'GET', body, headers: cookie ? { cookie } : {},
      signal: AbortSignal.timeout(10000), redirect: 'error', cache: 'no-store',
    });
    if (!res.ok) throw new Error('Argyll and Bute form unavailable');
    cookie = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') || cookie;
    return await res.text();
  }
  function fields(html: string) {
    const $ = load(html);
    const form = $('input[name=postcode]').closest('form');
    const params = new URLSearchParams(form.serialize());
    if (!params.has('form_build_id') || !params.has('form_id')) throw new Error('Argyll and Bute form changed');
    params.set('postcode', postcode);
    params.set('op', form.find('input[type=submit]').first().attr('value') || 'Search');
    return params;
  }
  const results = await visit(fields(await visit()));
  const $ = load(results);
  const rows: BinAddress[] = [];
  $('select[name=address] option').each((_, el) => {
    const uprn = $(el).attr('value') || '';
    const display = $(el).text().trim();
    if (/^\d{1,12}$/.test(uprn) && display && !/^-?\s*select/i.test(display)) rows.push({ postcode, uprn, display });
  });
  return { rows, async select(uprn: string) {
    if (!rows.some(row => row.uprn === uprn)) throw new Error('Address not listed for this postcode');
    const params = fields(results);
    params.set('address', uprn);
    return parseArgyllDates(await visit(params));
  } };
}

export const argyllButeAdapter: BinAdapter = {
  async lookupAddresses(postcode) { return (await search(postcode)).rows; },
  async getCollections(address) { return (await search(address.postcode)).select(address.uprn); },
};
