// St Helens uses a GOSS form. Its hidden fields and cookies live only for
// the current search. Repeat the postcode step to verify the selected option.
import { load } from 'cheerio';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import { normalisePostcode, parseUkDate, dedupeCollections } from '../parsing';

export const ST_HELENS_GSS_CODE = 'E08000013';
const origin = 'https://www.sthelens.gov.uk';
const page = origin + '/article/3473/Check-your-collection-dates';
const addressField = 'RESIDENTCOLLECTIONDATES_PAGE1_ADDRESS';

export function parseHelensCalendar(html: string) {
  const $ = load(html);
  const out: BinCollection[] = [];
  $('main table').each((_, table) => {
    let month = '';
    $(table).find('tr').each((_, tr) => {
      const heading = $(tr).find('th').text().trim();
      if (/^[a-z]+ \d{4}$/i.test(heading)) month = heading;
      const cells = $(tr).find('td');
      if (!month || cells.length < 4) return;
      const date = parseUkDate(cells.first().text().trim() + ' ' + month);
      if (!date) return;
      const notes = cells.last().text().replace(/\s+/g, ' ').trim();
      const streams: [RegExp, BinCollection['bin_type']][] = [
        [/general|non-recyclable/i,'general'], [/\brecycling\b/i,'recycling'],
        [/garden/i,'garden'], [/food/i,'food'],
      ];
      for (const [re, bin_type] of streams) {
        if (re.test(notes)) out.push({ date, bin_type, colour: 'unknown', frequency: 'unknown', notes });
      }
    });
  });
  return dedupeCollections(out);
}

async function search(raw: string) {
  const postcode = normalisePostcode(raw);
  const jar = new Map<string,string>();
  async function visit(url: string, body?: URLSearchParams) {
    for (let i = 0; i < 5; i++) {
      if (new URL(url).origin !== origin) throw new Error('Unexpected St Helens redirect');
      const cookie = Array.from(jar, ([k,v]) => k + '=' + v).join('; ');
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET', body, headers: cookie ? { cookie } : {},
        redirect: 'manual', signal: AbortSignal.timeout(10000), cache: 'no-store',
      });
      for (const entry of response.headers.getSetCookie()) {
        const [key,...value] = entry.split(';')[0].split('=');
        jar.set(key, value.join('='));
      }
      const location = response.headers.get('location');
      if (location && [302,303].includes(response.status)) {
        url = new URL(location, url).href;
        body = undefined;
        continue;
      }
      if (!response.ok) throw new Error('St Helens form unavailable');
      return response.text();
    }
    throw new Error('St Helens redirect limit');
  }
  async function submit(html: string, field: string, value: string) {
    const $ = load(html);
    const form = $('main form').first();
    const button = form.find('button[type=submit]').first();
    const action = form.attr('action');
    const name = button.attr('name');
    if (!action || !name || !form.find('[name="' + field + '"]').length) throw new Error('St Helens form changed');
    const params = new URLSearchParams(form.serialize());
    params.set(name,button.attr('value') || '');
    params.set(field,value);
    return visit(new URL(action, page).href, params);
  }
  const html = await submit(await visit(page), 'RESIDENTCOLLECTIONDATES_PAGE1_POSTCODE', postcode);
  const $ = load(html);
  const rows: BinAddress[] = [];
  $('select[name="' + addressField + '"] option').each((_,el) => {
    const uprn = $(el).attr('value') || '';
    const display = $(el).text().trim();
    if (/^\d{1,12}$/.test(uprn) && display && !/select an address/i.test(display)) rows.push({ uprn, display, postcode });
  });
  return { rows, async select(id: string) {
    if (!rows.some(row => row.uprn === id)) throw new Error('Address no longer available');
    return parseHelensCalendar(await submit(html, addressField, id));
  } };
}

export const stHelensAdapter: BinAdapter = {
  async lookupAddresses(postcode) { return (await search(postcode)).rows; },
  async getCollections(address) { return (await search(address.postcode)).select(address.uprn); },
};
