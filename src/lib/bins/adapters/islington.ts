/**
 * London Borough of Islington bin day adapter.
 * GSS: E09000019
 *
 * Two plain GETs on islington.gov.uk:
 *   1. /your-area?Postcode={pc}                  → <select id="Uprn"> options
 *   2. /your-area?Postcode={pc}&Uprn={uprn}      → "Waste and recycling collections" section
 *
 * Islington gives DAY-OF-WEEK schedules ("collected every week on Tuesday, Friday")
 * rather than specific dates — we compute the next occurrence per day.
 */

import { load } from 'cheerio';
import { londonDateKey } from '../collection-time';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections, safeFetch } from '../parsing';

const GSS_CODE = 'E09000019';
const BASE_URL = 'https://www.islington.gov.uk';

const services: [RegExp,BinCollection['bin_type']][] = [
  [/non[ -]?recycl|rubbish|domestic|general|residual|refuse/i, 'general'],
  [/food/i, 'food'],
  [/garden|green waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl/i, 'recycling'],
];

const weekdays = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
// https://www.islington.gov.uk/contact-us/christmas-opening-times
// Apply once to the usual day. For example the 31 December round still
// runs on 2 January even though the normal Saturday round is cancelled.
const changes: Record<string,string|null> = {
  '2026-12-24':'2026-12-24',
  '2026-12-25':null, '2026-12-26':null, '2026-12-27':null,
  '2026-12-28':'2026-12-29', '2026-12-29':'2026-12-30',
  '2026-12-30':'2026-12-31', '2026-12-31':'2027-01-02',
  '2027-01-01':'2027-01-04', '2027-01-02':null, '2027-01-03':null,
  '2027-01-04':'2027-01-05', '2027-01-05':'2027-01-06',
  '2027-01-06':'2027-01-07', '2027-01-07':'2027-01-08',
  '2027-01-08':'2027-01-09', '2027-01-09':'2027-01-10',
  '2027-01-10':'2027-01-11', '2027-01-11':'2027-01-12',
  '2027-01-12':'2027-01-13', '2027-01-13':'2027-01-14',
  '2027-01-14':'2027-01-15', '2027-01-15':'2027-01-16',
  '2027-01-16':null, '2027-01-17':null,
};

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const selectMatch = html.match(/<select[^>]*id="Uprn"[^>]*>([\s\S]*?)<\/select>/i);
  if (!selectMatch) return [];

  const out: BinAddress[] = [];
  const optionRe = /<option\s+value="(\d+)">([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optionRe.exec(selectMatch[1])) !== null) {
    const display = m[2].trim();
    if (!m[1] || display.toLowerCase().includes('please select')) continue;
    out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

export function islingtonDates(html: string, now = new Date(), expected?: string): BinCollection[] {
  const $ = load(html);
  if (expected!==undefined) {
    const selected = $('#Uprn option[selected]');
    if (!/^\d+$/.test(expected) || selected.length!==1 || selected.attr('value')!==expected) return [];
  }
  const today = londonDateKey(now);
  const midnight = Date.parse(today);
  const out: BinCollection[] = [];
  let waste = false;
  $('h2, li').each((_,el)=>{
    const text = $(el).text().replace(/\s+/g,' ').trim();
    if ($(el).is('h2')) {
      waste = /^Waste and recycling collections$/i.test(text);
      return;
    }
    if (!waste || $(el).find('li').length) return;
    // A fortnightly weekday without a starting week is ambiguous.
    const match = /^(.+?), collected every week on (.+?)\.?$/i.exec(text);
    if (!match) return;
    const label = match[1].split(' - ')[0];
    const bin_type = services.find(([re])=>re.test(label))?.[1];
    if (!bin_type) return;
    const days = match[2].toLowerCase().split(/,\s*(?:and )?| and /).map(day=>weekdays.indexOf(day));
    if (days.includes(-1)) return;
    // Look back far enough to include a delayed visit still to come.
    for (let offset=-3;offset<42;offset++) {
      const day = new Date(midnight+offset*86400000);
      if (!days.includes(day.getUTCDay())) continue;
      const usual = day.toISOString().slice(0,10);
      const holiday = bin_type!=='glass' && Object.hasOwn(changes,usual);
      const date = holiday ? changes[usual] : usual;
      if (!date || date<today) continue;
      out.push({bin_type,date,colour:'unknown',frequency:'weekly',dateSource:holiday?'holiday':'estimate'});
    }
  });
  return dedupeCollections(out).sort((a,b)=>a.date.localeCompare(b.date));
}

export const islingtonAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}/your-area?Postcode=${encodeURIComponent(postcode)}`,
  parseAddresses,
  collectionUrl: (address) =>
    `${BASE_URL}/your-area?Postcode=${encodeURIComponent(address.postcode)}&Uprn=${encodeURIComponent(address.uprn)}`,
  // Property pages sometimes take longer than the default 20 seconds.
  fetcher: (url,init) => safeFetch(url,{...init,timeoutMs:40000,tag:'Islington'}),
  parseCollections: (html,address) => islingtonDates(html,new Date(),address.uprn),
  dedupe: false,
});

export { GSS_CODE as ISLINGTON_GSS_CODE };
