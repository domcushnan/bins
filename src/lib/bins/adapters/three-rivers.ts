/**
 * Three Rivers District Council bin day adapter.
 * GSS: E07000102
 *
 * The council's bin collection day link opens an AchieveForms
 * (Granicus/Firmstep) form on my.threerivers.gov.uk, backed by Bartec. Its
 * steps are read-only apibroker lookups (see _achieve-lookup.ts):
 *
 *   1. runLookup 569502c503341 { postcode_search }   (address sub-form)
 *        → rows { display, uprn, postcode, … }
 *   2. runLookup 58986058d4be0 (no inputs) → { token }, the short-lived
 *      Bartec key the form fetches on load
 *   3. runLookup 58ac332f9e831 { token, UPRN, todaysdate, twoweeks }
 *        → rows { ID, JobName: "140 REFUSE", Date: "DD-MM-YYYY" }
 *
 * The window is the form's own: today plus 14 days. Lookup ids and field
 * names come from the published form definition. Only lookups are run;
 * nothing is submitted.
 */

import { collectionDateKey } from '../collection-time';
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

const GSS_CODE = 'E07000102';
const PORTAL = 'https://my.threerivers.gov.uk';
const ADDRESS_SECTION = 'Section 1';
const DATES_SECTION = 'Your collection dates';
const ADDRESS_LOOKUP_ID = '569502c503341';
const TOKEN_LOOKUP_ID = '58986058d4be0';
const CALENDAR_LOOKUP_ID = '58ac332f9e831';
const TAG = 'Three Rivers';
const WINDOW_DAYS = 14;

// ── Parsing ──────────────────────────────────────────────────────────────────

export function parseThreeRiversAddresses(body: AchieveLookupResponse, postcode: string): BinAddress[] {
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

/** "DD-MM-YYYY" or "DD/MM/YYYY", optionally followed by a time → ISO date. */
function parseJobDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** "140 REFUSE" → "Refuse (140L)"; "FOOD POD" → "Food pod". */
function describeJob(job: string): string {
  const m = job.replace(/\s+/g, ' ').trim().match(/^(\d+)\s+(.*)$/);
  const name = (m ? m[2] : job).trim().toLowerCase();
  const label = name.charAt(0).toUpperCase() + name.slice(1);
  return m ? `${label} (${m[1]}L)` : label;
}

export function parseThreeRiversJobs(body: AchieveLookupResponse, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of achieveRows(body)) {
    const job = achieveStr(row.JobName);
    const date = parseJobDate(achieveStr(row.Date));
    if (!job || !date || !collectionDateKey(date) || date < today) continue;
    out.push({
      bin_type: inferBinType(job),
      date,
      colour: 'unknown',
      frequency: 'unknown',
      dateSource: 'council',
      notes: describeJob(job),
    });
  }
  return dedupeCollections(out).sort(
    (a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type),
  );
}

// ── Adapter ──────────────────────────────────────────────────────────────────

function isoDay(d: Date): string {
  return `${londonToday(d)}T00:00:00`;
}

export const threeRiversAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openAchieveSession(PORTAL, TAG);
    const body = await runAchieveLookup(PORTAL, TAG, session, ADDRESS_LOOKUP_ID, ADDRESS_SECTION, {
      postcode_search: postcode,
    });
    return parseThreeRiversAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const session = await openAchieveSession(PORTAL, TAG);
    const tokenRow = achieveRows(
      await runAchieveLookup(PORTAL, TAG, session, TOKEN_LOOKUP_ID, DATES_SECTION, {}),
    )[0];
    const token = achieveStr(tokenRow?.token);
    if (!token) throw new Error(`${TAG}: collection service unavailable`);
    const now = new Date();
    const body = await runAchieveLookup(PORTAL, TAG, session, CALENDAR_LOOKUP_ID, DATES_SECTION, {
      token,
      UPRN: uprn,
      todaysdate: isoDay(now),
      twoweeks: isoDay(new Date(now.getTime() + WINDOW_DAYS * 86_400_000)),
    });
    return parseThreeRiversJobs(body, now);
  },
};

export { GSS_CODE as THREE_RIVERS_GSS_CODE };
