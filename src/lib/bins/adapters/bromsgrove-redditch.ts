import { load } from 'cheerio';
import { dedupeCollections, normalisePostcode, parseUkDate } from '../parsing';
import { londonToday } from './_devon-address-finder';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';

// Both district notices supersede unchanged dates in the property calendars.
// https://www.bromsgrove.gov.uk/news/posts/have-a-wheelie-good-christmas-check-your-festive-bin-collections/
// https://www.redditchbc.gov.uk/news/posts/yule-need-to-check-this-festive-bin-changes-in-redditch/
const holiday = new Map([['2026-12-25','2026-12-28'],['2027-01-01','2027-01-04']]);

export function districtOptions(html: string, postcode: string) {
  const $ = load(html);
  if (!$('form[action="/BinCollections/Details"]').length) throw new Error('Unexpected bin finder page');
  const rows = new Map<string, BinAddress>();
  $('select[name=UPRN] option').each((_, el) => {
    const uprn = $(el).attr('value') ?? '';
    const display = $(el).text().trim().replace(/\s+/g,' ');
    if (/^\d{4,12}$/.test(uprn) && display) rows.set(uprn, {uprn, display, postcode});
  });
  return Array.from(rows.values());
}

export function districtDates(html: string, now = new Date()) {
  const $ = load(html);
  const today = londonToday(now);
  const rows: BinCollection[] = [];
  $('.collection-details-container').each((_, el) => {
    const label = $(el).prev('.heading-container').find('.heading').text().trim();
    const colour = /^(grey|green) bin$/i.exec(label)?.[1].toLowerCase();
    if (!colour) return;
    const bin_type = colour === 'green' ? 'recycling' : 'general';
    $(el).find('.caption, li').each((_, item) => {
      const raw = $(item).text().match(/\b\d{1,2} [a-z]+ \d{4}\b/i)?.[0];
      const scheduled = raw && parseUkDate(raw,now);
      if (!scheduled) return;
      const date = holiday.get(scheduled) ?? scheduled;
      if (date >= today) rows.push({bin_type, colour, date, frequency:'unknown', notes:label});
    });
  });
  return dedupeCollections(rows).sort((a,b)=>a.date.localeCompare(b.date));
}

function district(host: 'bromsgrove'|'redditchbc'): BinAdapter {
  async function submit(path:string, fields:Record<string,string>) {
    const result = await fetch('https://bincollections.'+host+'.gov.uk'+path, {
      method:'POST', body:new URLSearchParams(fields), signal:AbortSignal.timeout(15000),
      redirect:'error', cache:'no-store',
    });
    if (!result.ok) throw new Error('District bin finder unavailable');
    return result.text();
  }
  return {
    async lookupAddresses(raw) {
      const postcode = normalisePostcode(raw);
      return districtOptions(await submit('/', {PostCode:postcode}), postcode);
    },
    async getCollections(address) {
      if (!/^\d{4,12}$/.test(address.uprn)) throw new Error('Invalid property reference');
      return districtDates(await submit('/BinCollections/Details', {UPRN:address.uprn}));
    },
  };
}

export const bromsgroveAdapter = district('bromsgrove');
export const redditchAdapter = district('redditchbc');
