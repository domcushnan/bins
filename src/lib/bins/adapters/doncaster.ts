/**
 * City of Doncaster Council bin day adapter.
 * GSS: E08000017
 *
 * Compass platform JSON calendar API:
 *   GET /Compass/PremiseDetail/GetCollectionsForCalendar
 *       ?UPRN={uprn}&Start={epochSeconds}&End={epochSeconds}
 *   Returns { slots: [{ title, start: "/Date(ms+0000)/", backgroundColor,
 *            wasteGroupId }] }.
 *
 * IMPORTANT: Start/End are Unix seconds (not milliseconds — passing ms → 500).
 * No public postcode→UPRN API; lookupAddresses returns a postcode placeholder.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E08000017';

const CALENDAR_URL = 'https://www.doncaster.gov.uk/Compass/PremiseDetail/GetCollectionsForCalendar';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const WASTE_GROUP_MAP: Record<
  string,
  { bin_type: BinCollection['bin_type']; colour: string }
> = {
  'DOM-REFUSE':    { bin_type: 'general',   colour: 'black' },
  'DOM-RECYCLING': { bin_type: 'recycling', colour: 'blue'  },
  'DOM-GREEN':     { bin_type: 'garden',    colour: 'green' },
  'DOM-BULKY':     { bin_type: 'other',     colour: 'unknown' },
  'DOM-REUSEABLE': { bin_type: 'other',     colour: 'unknown' },
};

const TITLE_MAP: Array<[RegExp, BinCollection['bin_type'], string]> = [
  [/recycl/i,                                'recycling', 'blue'],
  [/garden|green/i,                          'garden',    'green'],
  [/food/i,                                  'food',      'brown'],
  [/glass/i,                                 'glass',     'purple'],
  [/black|general|refuse|rubbish|residual/i, 'general',   'black'],
];

function resolveSlot(
  title: string,
  wasteGroupId?: string,
  backgroundColor?: string,
): { bin_type: BinCollection['bin_type']; colour: string } {
  if (wasteGroupId && WASTE_GROUP_MAP[wasteGroupId]) return WASTE_GROUP_MAP[wasteGroupId];
  for (const [re, bin_type, colour] of TITLE_MAP) {
    if (re.test(title)) return { bin_type, colour };
  }
  if (backgroundColor) {
    const c = backgroundColor.toLowerCase();
    if (c === '#000000') return { bin_type: 'general',   colour: 'black' };
    if (c === '#4443c2') return { bin_type: 'recycling', colour: 'blue'  };
    if (c === '#558354') return { bin_type: 'garden',    colour: 'green' };
  }
  return { bin_type: 'other', colour: 'unknown' };
}

function parseDotNetDate(raw: string): string | null {
  const m = raw.match(/\/Date\((\d+)(?:[+-]\d+)?\)\//);
  if (!m) return null;
  return new Date(parseInt(m[1], 10)).toISOString().slice(0, 10);
}

interface CompassSlot {
  title?: string;
  start?: string;
  backgroundColor?: string;
  wasteGroupId?: string;
}

const collectionImpl = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => CALENDAR_URL,
  parseAddresses: () => [],

  collectionUrl: (address) => {
    const nowS = Math.floor(Date.now() / 1000);
    const endS = nowS + 180 * 24 * 3600;
    const url = new URL(CALENDAR_URL);
    url.searchParams.set('UPRN', address.uprn);
    url.searchParams.set('Start', String(nowS));
    url.searchParams.set('End', String(endS));
    return url.toString();
  },
  collectionRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      'Referer': 'https://www.doncaster.gov.uk/',
    },
  }),
  parseCollections: (json): BinCollection[] => {
    const slots = (json as { slots?: CompassSlot[] }).slots ?? [];
    const out: BinCollection[] = [];
    const seen = new Set<string>();

    for (const slot of slots) {
      const title = slot.title ?? '';
      const dateStr = parseDotNetDate(slot.start ?? '');
      if (!dateStr) continue;
      if (slot.wasteGroupId === 'DOM-BULKY' || slot.wasteGroupId === 'DOM-REUSEABLE') continue;

      const { bin_type, colour } = resolveSlot(title, slot.wasteGroupId, slot.backgroundColor);
      const key = `${dateStr}:${bin_type}`;
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({
        bin_type,
        date: dateStr,
        colour,
        frequency: 'fortnightly',
        notes: title || undefined,
      });
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  },
});

export const doncasterAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    return [{ uprn: '', display: 'Enter your UPRN', postcode: pc }];
  },
  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    // Skip postcode-shaped uprns that wouldn't pass the API.
    if (!/^\d{6,}$/.test(address.uprn)) return [];
    return collectionImpl.getCollections(address);
  },
};

export { GSS_CODE as DONCASTER_GSS_CODE };
