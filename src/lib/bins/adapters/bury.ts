/**
 * Bury Metropolitan Borough Council bin day adapter.
 * GSS: E08000002
 *
 * Two pure JSON endpoints on bury.gov.uk/app-services:
 *   1. /getProperties?postcode={pc-no-space}
 *      → { response: [{ id, addressLine1, city, postcode }] }
 *   2. /getPropertyById?id={id}
 *      → { response: { bins: {grey,brown,green,blue}, calendar: [{ date, dates: [{ date, bins[] }] }] } }
 *
 * Bin colour palette:
 *   grey → general, brown → garden+food, green → paper/card, blue → glass/plastic
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E08000002';

const BASE_URL = 'https://www.bury.gov.uk/app-services';

const COLOUR_TO_TYPE: Record<string, { bin_type: BinCollection['bin_type']; colour: string }> = {
  grey:  { bin_type: 'general',   colour: 'grey'  },
  brown: { bin_type: 'garden',    colour: 'brown' },
  green: { bin_type: 'recycling', colour: 'green' },
  blue:  { bin_type: 'recycling', colour: 'blue'  },
};

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

/** "Thursday 14th" + "May 2026" → "2026-05-14" */
function parseCalendarDate(dayStr: string, monthYearStr: string): string | null {
  const dayMatch = dayStr.match(/(\d{1,2})(?:st|nd|rd|th)?$/);
  if (!dayMatch) return null;
  const myMatch = monthYearStr.match(/([A-Za-z]+)\s+(\d{4})/);
  if (!myMatch) return null;
  const monthNum = MONTHS[myMatch[1].toLowerCase()];
  if (!monthNum) return null;
  return `${myMatch[2]}-${monthNum}-${dayMatch[1].padStart(2, '0')}`;
}

interface BuryProperty { id: string; addressLine1: string; city: string; postcode: string }
interface BuryPropertiesResponse { error?: string | null; response?: BuryProperty[] }

interface BuryBinEntry { collection: boolean; nextCollection?: string; description?: string }
interface BuryCalendarDay { date: string; bins: string[] }
interface BuryCalendarMonth { date: string; dates: BuryCalendarDay[] }
interface BuryPropertyResponse {
  response?: {
    bins?: Record<string, BuryBinEntry>;
    calendar?: BuryCalendarMonth[];
  };
}

export const buryAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${BASE_URL}/getProperties?postcode=${encodeURIComponent(postcode.replace(/\s+/g, ''))}`,

  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as BuryPropertiesResponse;
    if (data.error || !Array.isArray(data.response)) return [];
    return data.response.map(p => ({
      uprn: p.id,
      display: [p.addressLine1, p.city, p.postcode].filter(Boolean).join(', '),
      postcode: p.postcode ?? postcode,
    }));
  },

  collectionUrl: (address) =>
    `${BASE_URL}/getPropertyById?id=${encodeURIComponent(address.uprn)}`,

  parseCollections: (json): BinCollection[] => {
    const prop = (json as BuryPropertyResponse).response;
    if (!prop) return [];

    const today = new Date().toISOString().slice(0, 10);
    const out: BinCollection[] = [];
    const seen = new Set<string>();

    // Calendar gives ~3 months of dates per bin.
    for (const month of prop.calendar ?? []) {
      for (const day of month.dates ?? []) {
        const iso = parseCalendarDate(day.date, month.date);
        if (!iso || iso < today) continue;
        for (const binColour of day.bins ?? []) {
          const typeDef = COLOUR_TO_TYPE[binColour.toLowerCase()];
          if (!typeDef) continue;
          const key = `${iso}:${typeDef.bin_type}:${binColour}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({
            bin_type: typeDef.bin_type,
            date: iso,
            colour: typeDef.colour,
            frequency: 'fortnightly',
            notes: prop.bins?.[binColour]?.description ?? binColour,
          });
        }
      }
    }

    // Fallback to nextCollection if calendar is empty.
    if (out.length === 0 && prop.bins) {
      for (const [colour, entry] of Object.entries(prop.bins)) {
        if (!entry.collection || !entry.nextCollection) continue;
        const typeDef = COLOUR_TO_TYPE[colour.toLowerCase()];
        if (!typeDef) continue;
        const m = entry.nextCollection.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/);
        if (!m) continue;
        const monthNum = MONTHS[m[2].toLowerCase()];
        if (!monthNum) continue;
        const iso = `${m[3]}-${monthNum}-${m[1].padStart(2, '0')}`;
        if (iso < today) continue;
        const key = `${iso}:${typeDef.bin_type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          bin_type: typeDef.bin_type,
          date: iso,
          colour: typeDef.colour,
          frequency: 'fortnightly',
          notes: entry.description ?? colour,
        });
      }
    }

    return out;
  },

  requestInit: { headers: { 'Accept': 'application/json' } },
});

export { GSS_CODE as BURY_GSS_CODE };
