/**
 * Mid Devon District Council bin day adapter.
 * GSS: E07000042
 *
 * The council's "Check collection dates" page links to an AchieveForms
 * (Granicus/Firmstep) form on my.middevon.gov.uk ("Collection Day Lookup").
 * Every step of that form is a read-only apibroker lookup (see
 * _achieve-lookup.ts), all on its "Your Address" section:
 *
 *   1. runLookup 64c24c3e7f5bb { postcode_search }
 *        → rows { display, uprn, postcode, … }
 *   2. one runLookup per service stream, each { listAddress, uprn }
 *        → rows { CollectionDay, display: "24-Dec-26", CollectionItems,
 *          Collection_Notes }
 *      Standard rounds: residual, recycling, food, organic. Properties on a
 *      combined round answer the "Combi" lookups instead; the rest come back
 *      empty.
 *
 * The dates are the council's own next collection per stream (bank holiday
 * moves included). Lookup ids and field names come from the published form
 * definition. Only lookups are run; nothing is submitted.
 */

import { collectionDateKey } from '../collection-time';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode } from '../parsing';
import { londonToday } from './_localgov-strict';
import {
  achieveRows,
  achieveStr,
  openAchieveSession,
  runAchieveLookup,
  type AchieveLookupResponse,
} from './_achieve-lookup';

const GSS_CODE = 'E07000042';
const PORTAL = 'https://my.middevon.gov.uk';
const SECTION = 'Your Address';
const ADDRESS_LOOKUP_ID = '64c24c3e7f5bb';
const TAG = 'Mid Devon';

interface Stream {
  lookupId: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
}

/** One lookup per stream; standard rounds first, then combined rounds. */
const STREAMS: readonly Stream[] = [
  { lookupId: '6423144f50ec0', bin_type: 'general', colour: 'black' },
  { lookupId: '642315aacb919', bin_type: 'recycling', colour: 'unknown' },
  { lookupId: '645e13a01dba1', bin_type: 'food', colour: 'blue' },
  { lookupId: '641c7ae9b4c96', bin_type: 'garden', colour: 'unknown' },
  { lookupId: '64231699483cf', bin_type: 'general', colour: 'black' },
  { lookupId: '642421bab7478', bin_type: 'recycling', colour: 'unknown' },
  { lookupId: '645e14020c9cc', bin_type: 'food', colour: 'blue' },
  { lookupId: '6424229605d13', bin_type: 'garden', colour: 'unknown' },
];

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

/** "24-Dec-26" (or "24-Dec-2026") → "2026-12-24". */
export function parseMidDevonDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s](\d{2}|\d{4})$/);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return null;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${year}-${month}-${m[1].padStart(2, '0')}`;
}

// ── Parsing ──────────────────────────────────────────────────────────────────

export function parseMidDevonAddresses(body: AchieveLookupResponse, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of achieveRows(body)) {
    const uprn = achieveStr(row.uprn);
    const display = achieveStr(row.display).replace(/\s+/g, ' ');
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    const returned=achieveStr(row.postcode);
    if (returned && normalisePostcode(returned)!==normalisePostcode(postcode)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** Turn one stream's lookup rows into collections, dropping past dates. */
export function parseMidDevonStream(
  body: AchieveLookupResponse,
  stream: Pick<Stream, 'bin_type' | 'colour'>,
  now: Date = new Date(),
): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of achieveRows(body)) {
    const date = parseMidDevonDate(achieveStr(row.display));
    if (!date || !collectionDateKey(date) || date < today) continue;
    const items = achieveStr(row.CollectionItems);
    const extra = achieveStr(row.Collection_Notes);
    // A combined round can explicitly list food on a later garden day.
    // The adapter removes overlap with the separate food result by day.
    if (stream.bin_type!=='food' && /^Blue Food Caddy and /i.test(items)) {
      out.push({date,bin_type:'food',colour:'blue',frequency:'unknown',dateSource:'council',notes:'Blue Food Caddy'});
    }
    out.push({
      bin_type: stream.bin_type,
      date,
      colour: stream.colour,
      frequency: 'unknown',
      dateSource: 'council',
      notes: [items, extra].filter(Boolean).join(' - ') || undefined,
    });
  }
  return out;
}

// ── Adapter ──────────────────────────────────────────────────────────────────

export const midDevonAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openAchieveSession(PORTAL, TAG);
    const body = await runAchieveLookup(PORTAL, TAG, session, ADDRESS_LOOKUP_ID, SECTION, {
      postcode_search: postcode,
    });
    return parseMidDevonAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const session = await openAchieveSession(PORTAL, TAG);
    const now = new Date();
    const results = await Promise.all(
      STREAMS.map(async stream => {
        const body = await runAchieveLookup(PORTAL, TAG, session, stream.lookupId, SECTION, {
          listAddress: uprn,
          uprn,
        });
        return parseMidDevonStream(body, stream, now);
      }),
    );
    return dedupeCollections(results.flat()).sort(
      (a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type),
    );
  },
};

export { GSS_CODE as MID_DEVON_GSS_CODE };
