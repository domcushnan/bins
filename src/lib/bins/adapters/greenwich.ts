/**
 * Royal Borough of Greenwich bin day adapter.
 * GSS: E09000011
 *
 *   Address: GET /apps/waste-collection/source.php?term={pc}
 *            → JSON array (strings or {label, value}); the address string
 *              itself is what the collection endpoint needs as the key
 *              (stored as uprn).
 *   Collection: POST /apps/waste-collection/ajax-response-uprn.php
 *               body: address={encoded address string}
 *               → JSON { Day, Frequency, RecyclingDay, RecyclingFrequency,
 *                  GardenWasteDay, …, FoodWasteDay, … } or "ADDRESS_NOT_FOUND".
 *
 * The API returns day-of-week only; we compute the next occurrence locally.
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E09000011';

const BASE_URL = 'https://www.royalgreenwich.gov.uk/site/custom_scripts/apps/waste-collection';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface CollectionResponse {
  Day?: string;
  Frequency?: string;
  RecyclingDay?: string;
  RecyclingFrequency?: string;
  GardenWasteDay?: string;
  GardenWasteFrequency?: string;
  FoodWasteDay?: string;
  FoodWasteFrequency?: string;
  [key: string]: string | undefined;
}

const DAY_INDEX: Record<string, number> = {
  Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3,
  Thursday: 4, Friday: 5, Saturday: 6,
};

function nextWeekdayDate(dayName: string): string | null {
  const target = DAY_INDEX[dayName];
  if (target === undefined) return null;
  const today = new Date();
  const diff = (target - today.getDay() + 7) % 7;
  const d = new Date(today);
  d.setDate(today.getDate() + (diff === 0 ? 0 : diff));
  return d.toISOString().slice(0, 10);
}

function parseFrequency(raw?: string): BinCollection['frequency'] {
  if (!raw) return 'unknown';
  const l = raw.toLowerCase();
  if (/weekly/.test(l)) return 'weekly';
  if (/fortnightly|alternate/.test(l)) return 'fortnightly';
  if (/monthly|4\s+week/.test(l)) return 'monthly';
  return 'unknown';
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/rubbish|domestic|general|residual|black/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black|rubbish|domestic/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

const SLOTS: Array<[string, keyof CollectionResponse, keyof CollectionResponse]> = [
  ['Rubbish',      'Day',           'Frequency'],
  ['Recycling',    'RecyclingDay',  'RecyclingFrequency'],
  ['Garden Waste', 'GardenWasteDay','GardenWasteFrequency'],
  ['Food Waste',   'FoodWasteDay',  'FoodWasteFrequency'],
];

export const greenwichAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => `${BASE_URL}/source.php?term=${encodeURIComponent(postcode)}`,
  addressRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, */*',
      'Referer': 'https://www.royalgreenwich.gov.uk/',
    },
  }),
  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    const out: BinAddress[] = [];
    for (const item of json) {
      let display: string;
      if (typeof item === 'string') display = item.trim();
      else if (item && typeof item === 'object' && 'value' in item) {
        display = String((item as { value: unknown }).value).trim();
      } else continue;
      if (!display) continue;
      out.push({ uprn: display, display, postcode });
    }
    return out;
  },

  collectionUrl: () => `${BASE_URL}/ajax-response-uprn.php`,
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, */*',
      'Origin': 'https://www.royalgreenwich.gov.uk',
      'Referer': 'https://www.royalgreenwich.gov.uk/',
    },
    body: `address=${encodeURIComponent(address.uprn)}`,
  }),
  parseCollections: (json): BinCollection[] => {
    if (typeof json === 'string') return [];
    if (!json || typeof json !== 'object') return [];
    const data = json as CollectionResponse;

    const out: BinCollection[] = [];
    for (const [label, dayKey, freqKey] of SLOTS) {
      const day = data[dayKey];
      const freq = data[freqKey];
      if (!day || day === 'N/A' || day === 'null') continue;
      const iso = nextWeekdayDate(day);
      if (!iso) continue;
      out.push({
        bin_type: inferBinType(label),
        date: iso,
        colour: inferColour(label),
        frequency: parseFrequency(freq),
      });
    }
    return dedupeCollections(out);
  },
});

export { GSS_CODE as GREENWICH_GSS_CODE };
