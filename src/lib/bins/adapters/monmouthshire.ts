/**
 * Monmouthshire County Council bin day adapter.
 * GSS: W06000021
 *
 * Two Astun iShare API calls on maps.monmouthshire.gov.uk:
 *   1. /getdata.aspx?RequestType=LocationSearch&type=jsonp&...&callback=__cb
 *      → JSONP wrapper: __cb({...}) — strip and parse
 *   2. /getdata.aspx?RequestType=LocalInfo&format=JSON&group=Domestic Waste Collections&uid={uprn}
 *      → plain JSON [{ Results: { Refuse: { nextdate, html }, Recycling: {...}, ... } }]
 *
 * No cookies/sessions. Wired via htmlScrapeAdapter with manual JSON.parse
 * inside parse callbacks (mixed JSONP + plain JSON shapes).
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'W06000021';

const BASE_URL = 'https://maps.monmouthshire.gov.uk';
const MAPSOURCE = 'Monmouthshire/API';
const REFERER = `${BASE_URL}/custom/lookup_widgets/waste_widget3.html`;

interface IShareLocResponse { columns?: string[]; data?: string[][] }

interface CollectionEntry { html?: string; nextdate?: string }
interface CollectionResult { Results?: Record<string, CollectionEntry> }

const BIN_TYPE_MAP: Record<string, BinCollection['bin_type']> = {
  Refuse: 'general',
  Recycling: 'recycling',
  Food: 'food',
  Glass: 'glass',
  Nappy: 'clinical',
  Garden: 'garden',
};

const COLOUR_MAP: Record<string, string> = {
  Refuse: 'black',
  Recycling: 'red',
  Food: 'blue',
  Glass: 'green',
  Nappy: 'yellow',
  Garden: 'brown',
};

const MONTH_MAP: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseNextDate(raw: string): string | null {
  const m = raw.trim().match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)(?:\s+(\d{4}))?/);
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const moNum = MONTH_MAP[m[2].toLowerCase()];
  if (!moNum) return null;

  let year: number;
  if (m[3]) year = parseInt(m[3], 10);
  else {
    const now = new Date();
    const candidate = new Date(`${now.getFullYear()}-${moNum}-${day}`);
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    year = candidate < todayMid ? now.getFullYear() + 1 : now.getFullYear();
  }
  return `${year}-${moNum}-${day}`;
}

function inferFrequency(html: string): BinCollection['frequency'] {
  if (/fortnightly/i.test(html)) return 'fortnightly';
  if (/weekly/i.test(html)) return 'weekly';
  if (/monthly/i.test(html)) return 'monthly';
  return 'unknown';
}

/** Strip JSONP wrapper "name({...})" → "{...}" */
function unwrapJsonp(text: string): string {
  return text.replace(/^\s*[a-zA-Z_$][\w$]*\s*\(/, '').replace(/\)\s*;?\s*$/, '');
}

export const monmouthshireAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => {
    const params = new URLSearchParams({
      RequestType: 'LocationSearch',
      type: 'jsonp',
      service: 'LocationSearch',
      location: postcode,
      pagesize: '100',
      startnum: '1',
      gettotals: 'false',
      mapsource: MAPSOURCE,
      callback: '__cb',
    });
    return `${BASE_URL}/getdata.aspx?${params}`;
  },

  parseAddresses: (text, postcode): BinAddress[] => {
    let data: IShareLocResponse;
    try {
      data = JSON.parse(unwrapJsonp(text)) as IShareLocResponse;
    } catch {
      return [];
    }
    if (!data.columns || !Array.isArray(data.data)) return [];
    const idxUid = data.columns.indexOf('UniqueId');
    const idxName = data.columns.indexOf('DisplayName');
    if (idxUid < 0 || idxName < 0) return [];

    return data.data
      .filter(row => row[idxUid] && row[idxName])
      .map(row => ({
        uprn: row[idxUid],
        display: row[idxName].replace(/<[^>]+>/g, ''),
        postcode,
      }));
  },

  collectionUrl: (address) => {
    const params = new URLSearchParams({
      RequestType: 'LocalInfo',
      ms: MAPSOURCE,
      format: 'JSON',
      group: 'Domestic Waste Collections',
      uid: address.uprn,
    });
    return `${BASE_URL}/getdata.aspx?${params}`;
  },

  parseCollections: (text): BinCollection[] => {
    let items: CollectionResult[];
    try {
      items = JSON.parse(text) as CollectionResult[];
    } catch {
      return [];
    }
    if (!Array.isArray(items)) return [];

    const out: BinCollection[] = [];
    for (const item of items) {
      if (!item?.Results) continue;
      for (const [typeName, entry] of Object.entries(item.Results)) {
        if (!entry?.nextdate) continue;
        const iso = parseNextDate(entry.nextdate);
        if (!iso) continue;
        out.push({
          bin_type: BIN_TYPE_MAP[typeName] ?? 'other',
          date: iso,
          colour: COLOUR_MAP[typeName] ?? 'unknown',
          frequency: inferFrequency(entry.html ?? ''),
          notes: typeName,
        });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  },

  baseHeaders: { 'Referer': REFERER },
});

export { GSS_CODE as MONMOUTHSHIRE_GSS_CODE };
