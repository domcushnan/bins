/**
 * West Lindsey District Council bin day adapter.
 * GSS: E07000142
 *
 * west-lindsey.gov.uk's "find your bin collection day" page embeds the
 * Statmap Aurora address box served from wlnk.statmap.co.uk. Both steps are
 * plain JSONP/JS GETs, no session needed:
 *
 *   1. GET /map/Cluster.svc/findLocation?callback=cb&script=\Cluster\Cluster.AuroraScript$&address=<postcode>
 *        → cb({ Locations: [{ Id, Description, X, Y }, …], TotalHits })
 *   2. GET /map/Cluster.svc/getpage?script=…&taskId=bins&format=js&updateOnly=true&query=id=<Id>
 *        → JS that fills #DR1 with "BLACK bin is Monday, 21/12 and then 5/01. …"
 *
 * The stored id is Aurora's location id (not a UPRN). Dates carry no year,
 * so the year is inferred relative to today in London; past dates are dropped.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';
import { londonDateKey } from '../collection-time';

export const WEST_LINDSEY_GSS_CODE = 'E07000142';
const TAG = 'West Lindsey';
const SERVICE = 'https://wlnk.statmap.co.uk/map/Cluster.svc';
const SCRIPT = '\\Cluster\\Cluster.AuroraScript$';
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

interface AuroraLocation {
  Id?: number | string;
  Description?: string;
}

interface AuroraFindResult {
  Error?: unknown;
  Locations?: AuroraLocation[];
}

/** Unwrap a JSONP answer: cb({...}) → {...}. */
export function parseJsonp(text: string): AuroraFindResult {
  const start = text.indexOf('(');
  const end = text.lastIndexOf(')');
  if (start < 0 || end <= start) throw new Error(`${TAG}: unexpected address answer`);
  try {
    return JSON.parse(text.slice(start + 1, end)) as AuroraFindResult;
  } catch {
    throw new Error(`${TAG}: address answer was not JSON`);
  }
}

export function locationsToAddresses(result: AuroraFindResult, postcode: string): BinAddress[] {
  if (result.Error) throw new Error(`${TAG}: address service reported an error`);
  const out: BinAddress[] = [];
  for (const loc of result.Locations ?? []) {
    const id = String(loc.Id ?? '').trim();
    const display = String(loc.Description ?? '').replace(/\s+/g, ' ').trim();
    if (/^\d+$/.test(id) && display) out.push({ uprn: id, display, postcode });
  }
  return out;
}

/** Pull the HTML assigned to #DR1 (the bin section) out of the getpage JS. */
export function extractBinHtml(js: string): string | null {
  const m = /getElementById\("DR1"\)\.innerHTML\s*=\s*("(?:[^"\\]|\\.)*")/.exec(js);
  if (!m) return null;
  try {
    return JSON.parse(m[1]) as string;
  } catch {
    return null;
  }
}

const STREAMS: Record<string, { bin_type: BinCollection['bin_type']; notes: string }> = {
  BLACK: { bin_type: 'general', notes: 'Black bin (general waste)' },
  BLUE: { bin_type: 'recycling', notes: 'Blue bin (recycling)' },
  PURPLE: { bin_type: 'recycling', notes: 'Purple-lidded bin (paper and card)' },
  ORANGE: { bin_type: 'food', notes: 'Food caddy' },
  GREEN: { bin_type: 'garden', notes: 'Green bin (garden waste)' },
  BROWN: { bin_type: 'garden', notes: 'Brown bin (garden waste)' },
};

function dayMonthToIso(raw: string, now: Date): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})$/.exec(raw.trim());
  if (!m) return null;
  const month = MONTH_NAMES[Number(m[2]) - 1];
  if (!month) return null;
  return parseUkDate(`${Number(m[1])} ${month}`, now);
}

/** Parse the #DR1 bin section into upcoming collections. */
export function parseBinHtml(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  const items = html.split(/<li>/i).slice(1);
  for (const item of items) {
    const colour = /class='waster([A-Z]+)'/.exec(item)?.[1];
    if (!colour) continue;
    const text = item.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const sentence = /bin is ([^.]*?)(?:\.|$)/i.exec(text)?.[1] ?? '';
    const andThen = /and then (\d{1,2}\/\d{1,2})/i.exec(text)?.[1];
    const first = /(\d{1,2}\/\d{1,2})/.exec(sentence)?.[1];
    const stream = STREAMS[colour] ?? { bin_type: 'other' as const, notes: `${colour.toLowerCase()} bin` };
    for (const raw of [first, andThen]) {
      if (!raw) continue;
      const date = dayMonthToIso(raw, now);
      if (!date || date < today) continue;
      out.push({
        bin_type: stream.bin_type,
        date,
        colour: colour.toLowerCase(),
        frequency: 'unknown',
        notes: stream.notes,
      });
    }
  }
  // Purple and blue are both recycling; keep each colour's own dates.
  const seen = new Set<string>();
  const unique = out.filter(c => {
    const key = `${c.date}:${c.colour}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.sort((a, b) => a.date.localeCompare(b.date));
}

export const westLindseyAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const params = new URLSearchParams({ callback: 'cb', script: SCRIPT, address: postcode });
    const res = await safeFetch(`${SERVICE}/findLocation?${params}`, { tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address lookup HTTP ${res!.status}`);
    return locationsToAddresses(parseJsonp(body ?? ''), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: invalid location id`);
    const params = new URLSearchParams({
      script: SCRIPT,
      taskId: 'bins',
      format: 'js',
      updateOnly: 'true',
      query: `id=${address.uprn}`,
    });
    const res = await safeFetch(`${SERVICE}/getpage?${params}`, { tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: schedule HTTP ${res!.status}`);
    const html = extractBinHtml(body ?? '');
    if (html === null) throw new Error(`${TAG}: unexpected schedule answer`);
    return parseBinHtml(html);
  },
};
