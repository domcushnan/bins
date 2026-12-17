/**
 * Blackpool Council bin day adapter.
 * GSS: E06000009
 *
 * The council's "bins calendar" self-service form
 * (selfservice.blackpool.gov.uk/ss/ssforms/binsCalendar) makes two
 * form-encoded POSTs, both without a session:
 *
 *   1. /SS/SSForms/binsCalendar/GetAddressOptions  inputtedAddress={postcode}
 *        → JSON [{ Address, UPRN, BuildingNo }], or an empty body when
 *          nothing matches
 *   2. /SS/SSForms/binsCalendar/ShowCalendarData    UPRN={uprn}&addressName=…
 *        → HTML fragment with a hidden <div id="collection-data"> holding
 *          JSON [{ FeatureName, Status, ScheduledDate: "YYYY-MM-DD",
 *          ExceptionDescription }] (Bartec jobs, past and future). When the
 *          back end fails it returns an "Unable to fetch collection
 *          information" alert instead.
 *
 * FeatureName is the container: "Grey lid bin" (household waste), "Blue lid
 * bin" (glass, cans and plastics), "Brown lid bin" (paper and card), a green
 * bin for subscribers' garden waste, and "Food caddy". Some properties are on
 * sack rounds instead (e.g. "Red sacks"); those keep their name in notes. A
 * small share of properties always get the error alert; we surface that as a
 * failure rather than an empty schedule.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, safeFetch } from '../parsing';
import { badgeColour, decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E06000009';
const BASE = 'https://selfservice.blackpool.gov.uk/SS/SSForms/binsCalendar';
const TAG = 'blackpool';

export interface BlackpoolAddressRow {
  Address?: string;
  UPRN?: string | number;
  BuildingNo?: string | number;
}

export interface BlackpoolJob {
  FeatureName?: string | null;
  Status?: string | null;
  ScheduledDate?: string | null;
  ExceptionDescription?: string | null;
}

export function parseAddressOptions(text: string, postcode: string): BinAddress[] {
  const body = text.trim();
  if (!body) return [];
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error('Blackpool: unexpected address response');
  }
  if (!Array.isArray(data)) throw new Error('Blackpool: unexpected address response');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const row of data as BlackpoolAddressRow[]) {
    const uprn = row.UPRN === undefined || row.UPRN === null ? '' : String(row.UPRN).trim();
    const display = (row.Address ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** Pull the hidden collection-data JSON out of the calendar fragment. */
export function extractJobs(html: string): BlackpoolJob[] {
  const m = /<div\b[^>]*\bid="collection-data"[^>]*>([\s\S]*?)<\/div>/i.exec(html);
  if (!m) {
    if (/unable to fetch collection information/i.test(html)) {
      throw new Error('Blackpool: collection information unavailable');
    }
    throw new Error('Blackpool: unexpected calendar response');
  }
  const raw = m[1].trim();
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    // The fragment may HTML-encode the JSON.
    data = JSON.parse(decodeHtmlText(raw));
  }
  if (!Array.isArray(data)) throw new Error('Blackpool: unexpected calendar data');
  return data as BlackpoolJob[];
}

function classify(feature: string): Pick<BinCollection, 'bin_type' | 'colour'> {
  const f = feature.toLowerCase();
  if (/food|caddy/.test(f)) return { bin_type: 'food', colour: 'unknown' };
  if (/grey|gray/.test(f)) return { bin_type: 'general', colour: 'grey' };
  if (/blue/.test(f)) return { bin_type: 'recycling', colour: 'blue' };
  if (/brown/.test(f)) return { bin_type: 'recycling', colour: 'brown' };
  if (/green|garden/.test(f)) return { bin_type: 'garden', colour: 'green' };
  // Sack rounds and anything new: keep the name in notes, colour if it says one.
  return { bin_type: 'other', colour: badgeColour(feature) };
}

export function jobsToCollections(jobs: BlackpoolJob[], today: string = londonToday()): BinCollection[] {
  const out: BinCollection[] = [];
  const seen = new Set<string>();
  for (const job of jobs) {
    const feature = (job.FeatureName ?? '').trim();
    const date = /^(\d{4}-\d{2}-\d{2})/.exec(job.ScheduledDate ?? '')?.[1];
    if (!feature || !date || date < today) continue;
    const key = `${date}|${feature.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...classify(feature), date, frequency: 'unknown', notes: feature });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function postForm(path: string, form: Record<string, string>): Promise<string> {
  const res = await safeFetch(`${BASE}/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: new URLSearchParams(form).toString(),
    tag: TAG,
    timeoutMs: 30_000,
  });
  if (!res) throw new Error(`Blackpool: ${path} failed (network)`);
  if (!res.ok) throw new Error(`Blackpool: ${path} HTTP ${res.status}`);
  return res.text();
}

export const blackpoolAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const text = await postForm('GetAddressOptions', { inputtedAddress: postcode });
    return parseAddressOptions(text, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const html = await postForm('ShowCalendarData', {
      UPRN: address.uprn,
      addressName: address.display,
    });
    return jobsToCollections(extractJobs(html));
  },
};

export { GSS_CODE as BLACKPOOL_GSS_CODE };
