/**
 * Spelthorne Borough Council bin day adapter.
 * GSS: E07000213
 *
 * Spelthorne's bin day form is an AchieveForms (Granicus/Firmstep) form on
 * spelthorne-self.achieveservice.com, backed by Bartec. Its apibroker
 * lookups are plain JSON calls (see _achieve-lookup.ts):
 *
 *   1. runLookup 59b4477d6d84e { postalcode }   → rows { display, value: uprn }
 *   2. runLookup 5f97e6e09fedd (no inputs)      → { tokenString }, the
 *      short-lived Bartec key the form fetches on load
 *   3. runLookup 66042a164c9a5 { uprn1, token, last2Weeks, endDate }
 *        → one row with <Stream>PrevCollection / <Stream>NextCollection
 *          ("YYYY-MM-DD") for Ref (refuse), Rec (recycling), Gw (garden)
 *          and any other stream, plus NoRecordMessage when unassigned
 *
 * Only lookups are run; nothing is submitted.
 */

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

const GSS_CODE = 'E07000213';
const PORTAL = 'https://spelthorne-self.achieveservice.com';
const SECTION = 'Property details';
const ADDRESS_LOOKUP_ID = '59b4477d6d84e';
const TOKEN_LOOKUP_ID = '5f97e6e09fedd';
const SCHEDULE_LOOKUP_ID = '66042a164c9a5';
const TAG = 'Spelthorne';
const WINDOW_DAYS = 42;
const DAY_MS = 86_400_000;

export function parseSpelthorneAddresses(body: AchieveLookupResponse, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of achieveRows(body)) {
    const uprn = achieveStr(row.value);
    const display = achieveStr(row.display).replace(/\s+/g, ' ');
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

const STREAMS: Record<string, { type: BinCollection['bin_type']; label: string }> = {
  ref: { type: 'general', label: 'Refuse' },
  rec: { type: 'recycling', label: 'Recycling' },
  gw: { type: 'garden', label: 'Garden waste' },
  food: { type: 'food', label: 'Food waste' },
  fw: { type: 'food', label: 'Food waste' },
};

/** Turn the schedule row's Prev/Next fields into upcoming collections. */
export function parseSpelthorneSchedule(body: AchieveLookupResponse, now: Date = new Date()): BinCollection[] {
  const row = achieveRows(body)[0];
  if (!row) throw new Error(`${TAG}: empty schedule response`);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const [key, value] of Object.entries(row)) {
    const m = /^([A-Za-z]+?)(?:Prev|Next)Collection$/.exec(key);
    if (!m) continue;
    const date = achieveStr(value).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const stream = STREAMS[m[1].toLowerCase()] ?? { type: 'other' as const, label: m[1] };
    out.push({ bin_type: stream.type, date, colour: 'unknown', frequency: 'unknown', notes: stream.label });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const spelthorneAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openAchieveSession(PORTAL, TAG);
    const body = await runAchieveLookup(PORTAL, TAG, session, ADDRESS_LOOKUP_ID, SECTION, {
      postalcode: postcode,
    });
    return parseSpelthorneAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const session = await openAchieveSession(PORTAL, TAG);
    const tokenRow = achieveRows(
      await runAchieveLookup(PORTAL, TAG, session, TOKEN_LOOKUP_ID, SECTION, {}),
    )[0];
    const token = achieveStr(tokenRow?.tokenString);
    if (!token) throw new Error(`${TAG}: collection service unavailable`);
    const now = new Date();
    const body = await runAchieveLookup(PORTAL, TAG, session, SCHEDULE_LOOKUP_ID, SECTION, {
      uprn1: uprn,
      token,
      last2Weeks: londonToday(new Date(now.getTime() - 14 * DAY_MS)),
      endDate: londonToday(new Date(now.getTime() + WINDOW_DAYS * DAY_MS)),
    });
    return parseSpelthorneSchedule(body, now);
  },
};

export { GSS_CODE as SPELTHORNE_GSS_CODE };
