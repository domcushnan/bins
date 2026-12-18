/**
 * Somerset Council bin day adapter.
 * GSS: E06000066
 *
 * somerset.gov.uk/collection-days redirects to the council's iTouchVision
 * iCollectionDay page (iportal.itouchvision.com/icollectionday/?uuid=...).
 * That React app calls the iPortal API on iweb.itouchvision.com with an
 * AES-encrypted P_PARAMETER header; the helpers in _itouchvision.ts do the
 * encryption.
 *
 *   lookupAddresses  GET kmbd/address        P_PARAMETER = enc({P_POSTCODE, ...})
 *                    → { ADDRESS: [{ UPRN, FULL_ADDRESS }] }
 *   getCollections   GET kmbd/collectionDay  P_PARAMETER = enc({P_UPRN, ...})
 *                    → { collectionDay: [{ binType, binColor, collectionDay,
 *                        followingDay?, isRescheduled? }] }, dates DD-MM-YYYY.
 *
 * The client and council ids come from the API's gdsv5/util/igetclientdetails
 * call for the page's uuid. Somerset lists food and dry recycling as separate
 * services ("Food Recycling", "Recycling Collection"), so food is matched
 * before recycling.
 */

import { somersetEvent } from '../somerset-notice';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, dedupeCollections, redactUrl, safeFetch } from '../parsing';
import { londonToday } from './_localgov-strict';
import { aesDecrypt, aesEncrypt } from './_itouchvision';
import { spacedPostcode } from './_renderform-lookup';

export const SOMERSET_GSS_CODE = 'E06000066';

const API_BASE = 'https://iweb.itouchvision.com/portal/itouchvision/';
const CLIENT_ID = 129;
const COUNCIL_ID = 34493;
const NAME = 'Somerset';
const TAG = 'somerset';

interface SomersetAddress { UPRN?: number | string; FULL_ADDRESS?: string }
interface SomersetBin {
  binType?: string;
  binColor?: string;
  collectionDay?: string;
  followingDay?: string;
  description?: string | null;
  isRescheduled?: string | boolean;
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

export function parseSomersetAddresses(data: unknown, postcode: string): BinAddress[] {
  const list = (data as { ADDRESS?: SomersetAddress[] } | null)?.ADDRESS;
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

function binType(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/recycl/i.test(name)) return 'recycling';
  if (/rubbish|refuse|general|residual/i.test(name)) return 'general';
  return 'other';
}

const HEX: Record<string, string> = {
  '#52595F': 'grey', '#808080': 'grey', '#000000': 'black', '#0078BB': 'blue',
  '#0000FF': 'blue', '#008000': 'green', '#A52A2A': 'brown',
};

function colour(name: string, hex: string | undefined): string {
  const named = /\b(blue|brown|black|grey|gray|green|red|purple)\b/i.exec(name);
  if (named) return named[1].toLowerCase() === 'gray' ? 'grey' : named[1].toLowerCase();
  const h = hex?.trim().toUpperCase();
  return (h && HEX[h]) || 'unknown';
}

/** "21-12-2026" → "2026-12-21". */
function isoDate(raw: string | undefined): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(raw?.trim() ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function frequency(dates: string[]): BinCollection['frequency'] {
  if (dates.length < 2) return 'unknown';
  const days = (Date.parse(dates[1]) - Date.parse(dates[0])) / 86_400_000;
  if (days >= 5 && days <= 9) return 'weekly';
  if (days >= 12 && days <= 17) return 'fortnightly';
  if (days >= 26 && days <= 36) return 'monthly';
  return 'unknown';
}

export function parseSomersetCollections(data: unknown, now: Date = new Date()): BinCollection[] {
  const list = (data as { collectionDay?: SomersetBin[] } | null)?.collectionDay;
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new Error(`${NAME}: unexpected collection response`);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const bin of list) {
    const name = (bin.binType ?? '').trim();
    const type = binType(name);
    const dates = [isoDate(bin.collectionDay), isoDate(bin.followingDay)].filter((d): d is string => !!d);
    const freq = frequency(dates);
    const moved = String(bin.isRescheduled) === 'true';
    for (const date of dates) {
      const event = somersetEvent({
        bin_type: type,
        date,
        colour: colour(name, bin.binColor),
        frequency: freq,
        dateSource: 'council',
        notes: moved && date === dates[0] ? `${name} (rescheduled)` : bin.description?.trim() || name,
      });
      if (event && event.date >= today) out.push(event);
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
}

export const somersetAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = spacedPostcode(rawPostcode);
    const data = await call(
      'kmbd/address',
      { P_POSTCODE: postcode, P_LANG_CODE: 'EN', P_CLIENT_ID: CLIENT_ID, P_COUNCIL_ID: COUNCIL_ID },
      true,
    );
    return parseSomersetAddresses(data, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${NAME}: invalid UPRN`);
    const data = await call(
      'kmbd/collectionDay',
      { P_UPRN: Number(address.uprn), P_CLIENT_ID: CLIENT_ID, P_COUNCIL_ID: COUNCIL_ID, P_LANG_CODE: 'EN' },
      false,
    );
    return parseSomersetCollections(data);
  },
};
