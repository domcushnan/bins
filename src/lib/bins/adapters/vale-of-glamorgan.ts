/**
 * Vale of Glamorgan (Bro Morgannwg) bin day adapter.
 * GSS: W06000014
 *
 *   Address: GET OS Places /search/places/v1/postcode (council's published
 *            API key, classification + LOCAL_CUSTODIAN_CODE:6950 filters)
 *            → results[].LPI{UPRN, ADDRESS, POSTCODE_LOCATOR}.
 *   Collection: GET myvale getdata.aspx JSONP (waste object with rounddays
 *               + residual/green calendar URLs); async parseCollections
 *               fetches both calendar HTML tables and projects forward,
 *               plus weekly recycling/food entries from recycling_food.
 *
 * No Puppeteer needed.
 */

import type { BinAddress, BinCollection } from '../types';
import {londonDateKey} from '../collection-time';
import {parseUkDate} from '../parsing';
import { jsonApiAdapter } from '../factories/json-api';

const GSS_CODE = 'W06000014';

// Ordnance Survey Places API key used by the council's own map. Supply it as
// VALE_OF_GLAMORGAN_OS_API_KEY (or your own OS Data Hub key).
function osApiKey(): string {
  const value = process.env.VALE_OF_GLAMORGAN_OS_API_KEY;
  if (!value) throw new Error('Vale of Glamorgan adapter not configured (VALE_OF_GLAMORGAN_OS_API_KEY)');
  return value;
}
const OS_BASE = 'https://api.os.uk/search/places/v1/postcode';

const OS_FQ_CLASS =
  'CLASSIFICATION_CODE:RD01 CLASSIFICATION_CODE:RD02 CLASSIFICATION_CODE:RD03 ' +
  'CLASSIFICATION_CODE:RD04 CLASSIFICATION_CODE:RD10 CLASSIFICATION_CODE:RH02 ' +
  'CLASSIFICATION_CODE:RI02 CLASSIFICATION_CODE:ZW CLASSIFICATION_CODE:RD06';
const OS_FQ_CUSTODIAN = 'LOCAL_CUSTODIAN_CODE:6950';

const MYVALE_BASE =
  'https://myvale.valeofglamorgan.gov.uk/getdata.aspx' +
  '?RequestType=LocalInfo' +
  '&ms=ValeOfGlamorgan%2FAllMaps' +
  '&group=Waste%7Cnew_refuse' +
  '&type=jsonp' +
  '&callback=__vog_cb' +
  '&uid=';

const UA = 'Mozilla/5.0 (compatible; BinDayBot/1.0)';

interface OsLpi { UPRN: string; ADDRESS: string; POSTCODE_LOCATOR: string }
interface OsResponse { results?: Array<{ LPI: OsLpi }> }

interface MyValeWaste {
  roundday_residual?: string;
  roundday_green?: string;
  recycling_food?: string;
  residualnextcollectiondate?: string;
  greenwastenextcollectiondate?: string;
  residual_calendar_url?: string;
  green_calendar_url?: string;
}
interface MyValeResponse { Results?: { waste?: MyValeWaste } }

const MONTH_MAP: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseMyvaleDate(raw:string){
  const date=parseUkDate(raw.trim().replace(/\s+/g,' '));
  const today=londonDateKey(new Date());
  if(!date || date<today || Date.parse(date)-Date.parse(today)>60*86400000) return null;
  const weekday=raw.trim().match(/^([a-z]+)day/i);
  return weekday && weekday[0].slice(0,3).toLowerCase()!==new Date(date).toUTCString().slice(0,3).toLowerCase()?null:date;
}

// https://www.valeofglamorgan.gov.uk/en/living/Recycling-and-Waste/Christmas-and-New-Year-Recycling-and-Waste-Information.aspx
function revised(date:string){
  if(date==='2026-12-25') return '2026-12-27';
  if(date==='2027-01-01') return '2027-01-02';
  return date;
}

export function nextWeeklyOccurrences(dayName: string, count: number, now=new Date()): string[] {
  const target=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].indexOf(dayName.trim().toLowerCase());
  if(target<0) return [];
  const today=londonDateKey(now);
  const start=Date.parse(today);
  const dates:string[]=[];
  // A Friday collection can still be upcoming when checked on the weekend.
  for(let i=-2; i<count*7 && dates.length<count;i++){
    const day=new Date(start+i*86400000);
    if(day.getUTCDay()!==target) continue;
    const date=revised(day.toISOString().slice(0,10));
    if(date>=today) dates.push(date);
  }
  return dates;
}

export function parseCalendarHtml(html:string,now=new Date()):string[]{
  const today=londonDateKey(now);

  const dates: string[] = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRe.exec(html)) !== null) {
    const cells: string[] = [];
    cellRe.lastIndex = 0;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
      cells.push(
        cellMatch[1]
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&nbsp;/g, ' ')
          .trim(),
      );
    }
    if (cells.length < 2) continue;

    const monthMatch = cells[0].match(/^([A-Za-z]+)\s+(\d{4})$/);
    if (!monthMatch) continue;
    const monthNum = MONTH_MAP[monthMatch[1].toLowerCase()];
    if (!monthNum) continue;

    const datesCell = cells[1];
    if (!/^\d{1,2}(?:(?:\s*,\s*|\s+and\s+)\d{1,2})*$/i.test(datesCell)) continue;

    const dayNums = datesCell.match(/\d+/g);
    if (!dayNums) continue;

    for (const dayStr of dayNums) {
      const iso = `${monthMatch[2]}-${monthNum}-${dayStr.padStart(2, '0')}`;
      if (parseUkDate(iso) && revised(iso)>=today) dates.push(revised(iso));
    }
  }
  return dates.sort();
}

async function fetchCalendarDates(url: string): Promise<string[]> {
  if(new URL(url).origin!=='https://www.valeofglamorgan.gov.uk') return [];
  const res = await fetch(url, { redirect:'error', signal:AbortSignal.timeout(12000), headers: { 'User-Agent': UA } }).catch(() => null);
  if (!res || !res.ok) return [];
  return parseCalendarHtml(await res.text().catch(() => ''));
}

function toTitleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

const addressImpl = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => {
    const pc = postcode.replace(/\s/g, '').toUpperCase();
    return `${OS_BASE}?postcode=${encodeURIComponent(pc)}` +
      `&dataset=lpi&lr=en` +
      `&fq=${encodeURIComponent(OS_FQ_CLASS)}` +
      `&fq=${encodeURIComponent(OS_FQ_CUSTODIAN)}`;
  },
  addressRequestInit: () => ({
    headers: { key: osApiKey(), 'User-Agent': UA },
  }),
  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as OsResponse;
    if (!data.results?.length) return [];
    return data.results.map(r => ({
      uprn: r.LPI.UPRN,
      display: toTitleCase(r.LPI.ADDRESS),
      postcode: r.LPI.POSTCODE_LOCATOR || postcode,
    }));
  },

  collectionUrl: (address) => MYVALE_BASE + encodeURIComponent(address.uprn),
  collectionRequestInit: () => ({ headers: { 'User-Agent': UA } }),
  parseCollections: async (json): Promise<BinCollection[]> => {
    const data = json as MyValeResponse;
    const waste = data?.Results?.waste;
    if (!waste) return [];

    const collections: BinCollection[] = [];

    // 1. Recycling + food waste (weekly).
    if (waste.recycling_food) {
      for (const date of nextWeeklyOccurrences(waste.recycling_food, 8)) {
        collections.push({
          bin_type: 'recycling',
          date,
          colour: 'blue',
          dateSource: 'estimate', frequency: 'weekly',
          notes: 'Recycling — weekly',
        });
        collections.push({
          bin_type: 'food',
          date,
          colour: 'brown',
          dateSource: 'estimate', frequency: 'weekly',
          notes: 'Food waste — weekly',
        });
      }
    }

    // 2. Black bags (residual) — 3-weekly via calendar URL.
    if (waste.residual_calendar_url) {
      for (const date of await fetchCalendarDates(waste.residual_calendar_url)) {
        collections.push({
          bin_type: 'general', date, colour: 'black', frequency: 'three-weekly', dateSource:'council',
          notes: `Black bag — ${waste.roundday_residual ?? '3-weekly'}`,
        });
      }
    } else if (waste.residualnextcollectiondate) {
      const iso = parseMyvaleDate(waste.residualnextcollectiondate);
      if (iso) collections.push({
        bin_type: 'general', date: revised(iso), colour: 'black', frequency: 'three-weekly', dateSource:'council',
        notes: `Black bag — ${waste.roundday_residual ?? '3-weekly'} (next only)`,
      });
    }

    // 3. Garden waste — fortnightly via calendar URL.
    if (waste.green_calendar_url) {
      for (const date of await fetchCalendarDates(waste.green_calendar_url)) {
        collections.push({
          bin_type: 'garden', date, colour: 'green', frequency: 'fortnightly', dateSource:'council',
          notes: `Garden waste — ${waste.roundday_green ?? 'fortnightly'} (subscription required)`,
        });
      }
    } else if (waste.greenwastenextcollectiondate) {
      const iso = parseMyvaleDate(waste.greenwastenextcollectiondate);
      if (iso && !/^(2026-12|2027-01)/.test(iso)) collections.push({
        bin_type: 'garden', date: revised(iso), colour: 'green', frequency: 'fortnightly', dateSource:'council',
        notes: `Garden waste — ${waste.roundday_green ?? 'fortnightly'} (next only; subscription required)`,
      });
    }

    const seen = new Set<string>();
    return collections
      .filter(c => {
        const key = `${c.date}:${c.bin_type}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  },

  // Strip JSONP wrapper: __vog_cb({...});
  unwrapResponse: (text) =>
    text.replace(/^__vog_cb\s*\(/, '').replace(/\);\s*$/, ''),
});

export const valeOfGlamorganAdapter = addressImpl;

export { GSS_CODE as VALE_OF_GLAMORGAN_GSS_CODE };
