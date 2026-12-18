/**
 * Hyndburn Borough Council bin day adapter.
 * GSS: E07000120
 *
 * The council's home page links to an iTouchVision "iApp" collection-day page
 * (iapp.itouchvision.com/iappcollectionday/?uuid=...). That React app talks to
 * the iApp production API at itouchvision.app, not the iweb host used by the
 * shared iCollectionDay helper (which returns no collections for Hyndburn).
 * Requests and responses use the same AES scheme, so we reuse its helpers:
 *
 *   lookupAddresses  GET kmbd/address        P_PARAMETER = enc({P_POSTCODE, ...})
 *                    → { ADDRESS: [{ UPRN, FULL_ADDRESS }] }
 *   getCollections   GET kmbd/collectionDay  P_PARAMETER = enc({P_UPRN, ...})
 *                    → { collectionDay: [{ binType, binColor, collectionDay,
 *                        followingDay, description }] }, dates as DD-MM-YYYY.
 *
 * The client and council ids come from the app's gdsv5/util/igetclientdetails
 * call for Hyndburn's uuid.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, redactUrl, safeFetch } from '../parsing';
import { londonToday } from './_localgov-strict';
import { aesDecrypt, aesEncrypt } from './_itouchvision';
import { spacedPostcode } from './_renderform-lookup';

export const HYNDBURN_GSS_CODE = 'E07000120';

const API_BASE = 'https://itouchvision.app/portal/itouchvision/';
const CLIENT_ID = 157;
const COUNCIL_ID = 34508;
const NAME = 'Hyndburn';
const TAG = 'hyndburn';

interface HyndburnAddress { UPRN?: number | string; FULL_ADDRESS?: string }
interface HyndburnBin {
  binType?: string;
  binColor?: string;
  collectionDay?: string;
  followingDay?: string;
  description?: string | null;
}

async function call(path: string, payload: unknown, strict: boolean): Promise<unknown> {
  const url = `${API_BASE}${path}`;
  const res = await safeFetch(url, {
    headers: { P_PARAMETER: aesEncrypt(payload), Accept: 'application/json' },
    tag: TAG,
  });
  const body = res ? await res.text() : null;
  if (strict) assertNotBlocked(res, body, NAME);
  if (!res) throw new Error(`${NAME}: no answer from ${redactUrl(url)}`);
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status} (${redactUrl(url)})`);
  const text = (body ?? '').trim();
  if (!/^[A-Fa-f0-9]+$/.test(text)) throw new Error(`${NAME}: unexpected response from ${redactUrl(url)}`);
  return aesDecrypt(text);
}

export function parseHyndburnAddresses(data: unknown, postcode: string): BinAddress[] {
  const list = (data as { ADDRESS?: HyndburnAddress[] } | null)?.ADDRESS;
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new Error(`${NAME}: unexpected address response`);
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const a of list) {
    const uprn = String(a.UPRN ?? '').trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn) || !a.FULL_ADDRESS?.trim()) continue;
    seen.add(uprn);
    out.push({ uprn, display: a.FULL_ADDRESS.replace(/\s+/g, ' ').trim(), postcode });
  }
  return out;
}

function binType(name: string, description: string): BinCollection['bin_type'] {
  const text = `${name} ${description}`;
  if (/garden/i.test(name)) return 'garden';
  if (/food/i.test(name)) return 'food';
  if (/recycl/i.test(name)) return 'recycling';
  if (/refuse|general|residual|rubbish/i.test(name)) return 'general';
  if (/garden/i.test(text)) return 'garden';
  if (/recycl/i.test(text)) return 'recycling';
  return 'other';
}

const HEX: Record<string, string> = {
  '#0000FF': 'blue', '#A52A2A': 'brown', '#000000': 'black', '#808080': 'grey',
  '#008000': 'green', '#00FF00': 'green', '#FF0000': 'red', '#800080': 'purple',
};

function colour(name: string, hex: string | undefined, type: BinCollection['bin_type']): string {
  const named = /\b(blue|brown|black|grey|gray|green|red|purple)\b/i.exec(name);
  if (named) return named[1].toLowerCase() === 'gray' ? 'grey' : named[1].toLowerCase();
  const h = hex?.trim().toUpperCase();
  if (h && HEX[h]) return HEX[h];
  if (type === 'general') return 'grey';
  return 'unknown';
}

/** "21-12-2026" → "2026-12-21". */
function isoDate(raw: string | undefined): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(raw?.trim() ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function frequency(dates: string[]): BinCollection['frequency'] {
  if (dates.length < 2) return 'unknown';
  const days = (Date.parse(dates[1]) - Date.parse(dates[0])) / 86_400_000;
  if (days === 7) return 'weekly';
  if (days === 14) return 'fortnightly';
  if (days === 28) return 'four-weekly';
  return 'unknown';
}

export function parseHyndburnCollections(data: unknown, now: Date = new Date()): BinCollection[] {
  const list = (data as { collectionDay?: HyndburnBin[] } | null)?.collectionDay;
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new Error(`${NAME}: unexpected collection response`);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const bin of list) {
    const name = (bin.binType ?? '').trim();
    const description = (bin.description ?? '').trim();
    const type = binType(name, description);
    const dates = [isoDate(bin.collectionDay), isoDate(bin.followingDay)].filter((d): d is string => !!d);
    const freq = frequency(dates);
    for (const date of dates) {
      if (date < today) continue;
      out.push({
        bin_type: type,
        date,
        colour: colour(name, bin.binColor, type),
        frequency: freq,
        dateSource: 'council',
        notes: description || name,
      });
    }
  }
  // A holiday can bring both recycling streams onto one day.
  const unique = new Map(out.map(c => [c.date + ':' + c.bin_type + ':' + c.colour, c]));
  return [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export const hyndburnAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = spacedPostcode(rawPostcode);
    const data = await call(
      'kmbd/address',
      { P_POSTCODE: postcode, P_LANG_CODE: 'EN', P_CLIENT_ID: CLIENT_ID, P_COUNCIL_ID: COUNCIL_ID },
      true,
    );
    return parseHyndburnAddresses(data, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${NAME}: invalid UPRN`);
    const data = await call(
      'kmbd/collectionDay',
      { P_UPRN: Number(address.uprn), P_CLIENT_ID: CLIENT_ID, P_COUNCIL_ID: COUNCIL_ID, P_LANG_CODE: 'EN' },
      false,
    );
    return parseHyndburnCollections(data);
  },
};
