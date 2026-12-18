import { load } from 'cheerio';
import { normalisePostcode, parseUkDate, dedupeCollections } from '../parsing';
import { londonToday } from './_devon-address-finder';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';

const origin = 'https://area.southnorfolkandbroadland.gov.uk';
const path = '/FindAddress';

// Only the Bins card is relevant. The same dashboard has other local services.
export function norfolkDates(html: string, now = new Date()) {
  const $ = load(html);
  const out: BinCollection[] = [];
  const today = londonToday(now);
  $('h3').filter((_, el) => $(el).text().trim() === 'Bins').parent().find('.row').each((_, el) => {
    const label = $(el).find('strong').first().text().trim();
    // Broadland shows a garden date to non-subscribers too.
    if (/if applicable/i.test(label)) return;
    const bin_type = /^recycling$/i.test(label) ? 'recycling'
      : /^food$/i.test(label) ? 'food' : /^rubbish$/i.test(label) ? 'general'
      : /^garden$/i.test(label) ? 'garden' : null;
    const raw = $(el).text().match(/\b\d{1,2} [a-z]+ \d{4}\b/i)?.[0];
    const date = raw && parseUkDate(raw, now);
    if (!bin_type || !date || date < today) return;
    const colour = $(el).find('img').attr('alt')?.match(/^(grey|black|green|brown|blue)\b/i)?.[1]?.toLowerCase();
    out.push({ date, bin_type, colour: colour ?? 'unknown', frequency: 'unknown', notes: label });
  });
  return dedupeCollections(out);
}

export function norfolkOptions(html: string, postcode: string) {
  const $ = load(html);
  const options = new Map<string, {address: BinAddress, value: string}>();
  $('#UprnAddress option').each((_, el) => {
    const value = $(el).attr('value') || '';
    const match = /^(\d{4,12});(.+)$/.exec(value);
    if (!match || options.has(match[1])) return;
    const display = $(el).text().trim() || match[2].trim();
    if (display) options.set(match[1], {address: {postcode, uprn: match[1], display}, value});
  });
  return options;
}

async function search(raw: string) {
  const postcode = normalisePostcode(raw);
  const jar = new Map<string,string>();
  const signal = AbortSignal.timeout(28000);
  async function visit(route: string, body?: URLSearchParams): Promise<string> {
    const cookie = Array.from(jar, ([k,v]) => k+'='+v).join('; ');
    const res = await fetch(origin+route, {method: body ? 'POST' : 'GET', body, signal,
      headers: cookie ? {cookie} : {}, cache:'no-store', redirect:'manual'});
    for (const c of res.headers.getSetCookie()) {
      const [k,...v] = c.split(';')[0].split('=');
      jar.set(k, v.join('='));
    }
    if (route === path+'/Submit' && [302,303].includes(res.status) &&
        new URL(res.headers.get('location') || route, origin).href === origin+'/') {
      await res.body?.cancel();
      return visit('/');
    }
    if (!res.ok) throw new Error('Norfolk form unavailable');
    return res.text();
  }
  const start = load(await visit(path));
  const form = start('#Postcode').closest('form');
  if (!form.length) throw new Error('Norfolk postcode form changed');
  const query = new URLSearchParams(form.serialize());
  query.set('Postcode', postcode);
  const html = await visit(path, query);
  const options = norfolkOptions(html, postcode);
  return {
    rows: Array.from(options.values(), o => o.address),
    async choose(uprn: string) {
      const item = options.get(uprn);
      if (!item) throw new Error('Address not offered');
      const $ = load(html);
      const form = $('#UprnAddress').closest('form');
      if (form.attr('action') !== path+'/Submit') throw new Error('Norfolk selection form changed');
      const body = new URLSearchParams(form.serialize());
      body.set('UprnAddress', item.value);
      return norfolkDates(await visit(path+'/Submit', body));
    },
  };
}

export const norfolkJointAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await search(pc)).rows; },
  async getCollections(a) { return (await search(a.postcode)).choose(a.uprn); },
};
