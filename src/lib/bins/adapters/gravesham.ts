/**
 * Gravesham Borough Council bin day adapter.
 * GSS: E07000109
 *
 * Gravesham's "Check your bin day" service is an AchieveForms
 * (Granicus/Firmstep) form on my.gravesham.gov.uk, backed by Bartec. Its
 * lookups are plain JSON calls to the apibroker (see _achieve-lookup.ts):
 *
 *   1. runLookup 58c855b298b88 { postcode_search }
 *        → rows { display, uprn, postcode, … }   (address sub-form)
 *   2. runLookup 5ee8854759297 (no inputs) → { tokenString }, the short-lived
 *      Bartec key the form itself fetches on load
 *   3. runLookup 5c8f869376376 { UPRNForAPI, tokenString, formatDateToday,
 *      formatDateTo, formatDateFrom }
 *        → rows { Date: "YYYY-MM-DDTHH:mm:ss", Name: "Empty Bin REFUSE 180L
 *          Empty Bin FOOD BIN", Round, Success }
 *
 * Lookup ids and field names come from the published form definition. Only
 * lookups are run; nothing is submitted.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, inferBinType, normalisePostcode } from '../parsing';
import { londonToday } from './_localgov-strict';
import {
  achieveRows,
  achieveStr,
  openAchieveSession,
  runAchieveLookup,
  type AchieveLookupResponse,
} from './_achieve-lookup';

const GSS_CODE = 'E07000109';
const PORTAL = 'https://my.gravesham.gov.uk';
const MAIN_SECTION = 'Check your bin day';
const ADDRESS_SECTION = 'Section 1';
const ADDRESS_LOOKUP_ID = '58c855b298b88';
const TOKEN_LOOKUP_ID = '5ee8854759297';
const JOBS_LOOKUP_ID = '5c8f869376376';
const TAG = 'Gravesham';
/** How far ahead the form asks for jobs. */
const WINDOW_DAYS = 60;

// ── Parsing ──────────────────────────────────────────────────────────────────

export function parseGraveshamAddresses(body: AchieveLookupResponse, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of achieveRows(body)) {
    const uprn = achieveStr(row.uprn);
    const display = achieveStr(row.display).replace(/\s+/g, ' ');
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: achieveStr(row.postcode) || postcode });
  }
  return out;
}

function tidy(service: string): string {
  const s = service.replace(/\s+/g, ' ').trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Each job row names one or more services ("Empty Bin RECYCLING 240L Empty
 * Bin FOOD BIN"); each becomes its own collection on that date. Throws when
 * the lookup does not report success.
 */
export function parseGraveshamJobs(body: AchieveLookupResponse, now: Date = new Date()): BinCollection[] {
  const rows = achieveRows(body);
  if (!rows.some(r => achieveStr(r.Success).toLowerCase() === 'true')) {
    throw new Error(`${TAG}: collection lookup did not succeed`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of rows) {
    const date = achieveStr(row.Date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const services = achieveStr(row.Name)
      .split(/empty\s+bin/i)
      .map(s => s.trim())
      .filter(Boolean);
    for (const service of services) {
      out.push({
        bin_type: inferBinType(service),
        date,
        colour: 'unknown',
        frequency: 'unknown',
        notes: tidy(service),
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

function isoDay(d: Date): string {
  return `${londonToday(d)}T00:00:00`;
}

export const graveshamAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openAchieveSession(PORTAL, TAG);
    const body = await runAchieveLookup(PORTAL, TAG, session, ADDRESS_LOOKUP_ID, ADDRESS_SECTION, {
      postcode_search: postcode,
    });
    return parseGraveshamAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const session = await openAchieveSession(PORTAL, TAG);
    const tokenRow = achieveRows(
      await runAchieveLookup(PORTAL, TAG, session, TOKEN_LOOKUP_ID, MAIN_SECTION, {}),
    )[0];
    const token = achieveStr(tokenRow?.tokenString);
    if (!token) throw new Error(`${TAG}: collection service unavailable`);
    const now = new Date();
    const body = await runAchieveLookup(PORTAL, TAG, session, JOBS_LOOKUP_ID, MAIN_SECTION, {
      UPRNForAPI: uprn,
      tokenString: token,
      formatDateToday: isoDay(now),
      formatDateFrom: isoDay(now),
      formatDateTo: isoDay(new Date(now.getTime() + WINDOW_DAYS * 86_400_000)),
    });
    return parseGraveshamJobs(body, now);
  },
};

export { GSS_CODE as GRAVESHAM_GSS_CODE };
