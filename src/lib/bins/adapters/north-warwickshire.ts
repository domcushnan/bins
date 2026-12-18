/**
 * North Warwickshire Borough Council bin day adapter.
 * GSS: E07000218
 *
 * The council's waste pages link to the "Waste Collections Calendar"
 * AchieveForms (Granicus/Firmstep) form on nwarks-ss.achieveservice.com,
 * backed by Bartec. Its steps are read-only apibroker lookups (see
 * _achieve-lookup.ts), all in the "Collection Details" section:
 *
 *   1. runLookup 58bd4de0ac7b8 { postcode_search }
 *        → rows { display, uprn, postcode, … }
 *   2. runLookup 695fc5d469d65 { testOrLive: "Live" }
 *        → { AuthenticateResponse }, the short-lived Bartec key the form
 *          fetches on load
 *   3. one runLookup per service, each with { uprn, AuthenticateResponse,
 *      dateTodayFormatted, date4WeeksFormatted } (YYYY-MM-DD):
 *        food 6964f19aac313, refuse 6964f19d080c5,
 *        recycling 6964f19bc2e2e, garden 695fc85344bb3
 *        → rows { ID, JobName: " Refuse 240L", Date: "DD/MM/YYYY" }
 *
 * The window is the form's own: today plus 80 days. Lookup ids and field
 * names come from the published form definition. Only lookups are run;
 * nothing is submitted.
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

const GSS_CODE = 'E07000218';
const PORTAL = 'https://nwarks-ss.achieveservice.com';
const SECTION = 'Collection Details';
const ADDRESS_LOOKUP_ID = '58bd4de0ac7b8';
const TOKEN_LOOKUP_ID = '695fc5d469d65';
const TAG = 'North Warwickshire';
/** How far ahead the form asks for jobs. */
const WINDOW_DAYS = 80;

type Service = { id: string; bin_type: BinCollection['bin_type'] };
const SERVICES: readonly Service[] = [
  { id: '6964f19d080c5', bin_type: 'general' },
  { id: '6964f19bc2e2e', bin_type: 'recycling' },
  { id: '6964f19aac313', bin_type: 'food' },
  { id: '695fc85344bb3', bin_type: 'garden' },
];

// ── Parsing ──────────────────────────────────────────────────────────────────

export function parseNorthWarwickshireAddresses(body: AchieveLookupResponse, postcode: string): BinAddress[] {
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

/** Colour only when the job name states one ("Green 240L"). */
function statedColour(name: string): string {
  const m = /\b(black|blue|brown|green|grey|gray|purple|red|white|yellow)\b/i.exec(name);
  if (!m) return 'unknown';
  const c = m[1].toLowerCase();
  return c === 'gray' ? 'grey' : c;
}

function isoFromUk(raw: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const check = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** Rows from one service lookup. Unreadable dates throw; past dates are dropped. */
export function parseNorthWarwickshireJobs(
  body: AchieveLookupResponse,
  binType: BinCollection['bin_type'],
  now: Date = new Date(),
): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of achieveRows(body)) {
    const rawDate = achieveStr(row.Date);
    const name = achieveStr(row.JobName).replace(/\s+/g, ' ');
    if (!rawDate && !name) continue;
    const date = isoFromUk(rawDate);
    if (!date) throw new Error(`${TAG}: unreadable collection date`);
    if (date < today) continue;
    out.push({
      bin_type: binType,
      date,
      colour: statedColour(name),
      frequency: 'unknown',
      ...(name ? { notes: name } : {}),
    });
  }
  return out;
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

function isoDay(d: Date): string {
  return londonToday(d);
}

export const northWarwickshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openAchieveSession(PORTAL, TAG);
    const body = await runAchieveLookup(PORTAL, TAG, session, ADDRESS_LOOKUP_ID, SECTION, {
      postcode_search: postcode,
    });
    return parseNorthWarwickshireAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const session = await openAchieveSession(PORTAL, TAG);
    const tokenRow = achieveRows(
      await runAchieveLookup(PORTAL, TAG, session, TOKEN_LOOKUP_ID, SECTION, { testOrLive: 'Live' }),
    )[0];
    const token = achieveStr(tokenRow?.AuthenticateResponse);
    if (!token) throw new Error(`${TAG}: collection service unavailable`);
    const now = new Date();
    const fields = {
      uprn,
      AuthenticateResponse: token,
      dateTodayFormatted: isoDay(now),
      date4WeeksFormatted: isoDay(new Date(now.getTime() + WINDOW_DAYS * 86_400_000)),
      testOrLive: 'Live',
    };
    const out: BinCollection[] = [];
    for (const service of SERVICES) {
      const body = await runAchieveLookup(PORTAL, TAG, session, service.id, SECTION, fields);
      out.push(...parseNorthWarwickshireJobs(body, service.bin_type, now));
    }
    return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
  },
};

export { GSS_CODE as NORTH_WARWICKSHIRE_GSS_CODE };
