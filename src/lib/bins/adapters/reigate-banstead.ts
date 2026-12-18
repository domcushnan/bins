/**
 * Reigate and Banstead Borough Council bin day adapter.
 * GSS: E07000211
 *
 * "Bins and recycling - collections calendar" on my.reigate-banstead.gov.uk
 * is an AchieveForms (Firmstep) form backed by the council's Bartec system.
 * We call the form's own lookups the way its page does:
 *
 *   1. GET  /authapi/isauthenticated?uri=…&hostname=…    → { "auth-session": sid }
 *   2. POST /apibroker/runLookup?id=592fe826d4611&sid=…   (postcode_search)
 *        → rows_data: { "0": { display, name: UPRN, uprn, postcode, … }, … }
 *   3. POST /apibroker/runLookup?id=609d41ca89251&sid=…
 *        (uprnPWB, minDate, maxDate as YYYY-MM-DD)
 *        → rows_data["0"].root: an HTML fragment, one block per day:
 *          <h3>Thursday 24 December 2026</h3> then a list of
 *          <img alt="Picture of a … bin"> <span>Food waste</span> items
 *
 * Lookup ids, section and field names come from the form definition the page
 * loads. Dates are already adjusted for bank holidays.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  inferBinType,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupHeaders,
  firmstepLookupUrl,
  type FirmstepSession,
} from './_firmstep';
import { decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000211';
const BASE = 'https://my.reigate-banstead.gov.uk';
const SERVICE = 'Bins_and_recycling___collections_calendar';
const SERVICE_PATH = '/en/service/';
const SECTION = 'Section 1';
const ADDRESS_LOOKUP = '592fe826d4611';
const CALENDAR_LOOKUP = '609d41ca89251';
const HORIZON_DAYS = 70;
const DAY_MS = 24 * 60 * 60 * 1000;
const TAG = 'reigate-banstead';

type Row = Record<string, unknown>;

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
}

/** Pull rows_data out of a runLookup response; throws on anything unexpected. */
export function rowsFromLookup(text: string): Row[] {
  let json: { status?: string; integration?: { transformed?: { rows_data?: unknown } } };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Reigate and Banstead bins: lookup returned non-JSON');
  }
  if (json.status === 'error') throw new Error('Reigate and Banstead bins: lookup failed');
  const transformed = json.integration?.transformed;
  if (!transformed || typeof transformed !== 'object') {
    throw new Error('Reigate and Banstead bins: lookup response missing data');
  }
  const rows = transformed.rows_data;
  if (rows == null || (Array.isArray(rows) && rows.length === 0)) return [];
  if (typeof rows !== 'object') throw new Error('Reigate and Banstead bins: lookup rows malformed');
  return Object.values(rows as Record<string, Row>);
}

export function rowsToAddresses(rows: Row[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    const uprn = str(r.uprn) || str(r.name);
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    const display = str(r.display);
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: str(r.postcode) || postcode });
  }
  return out;
}

function colourFrom(alt: string): string {
  const m = /\b(black|blue|brown|green|grey|purple|red)\b/i.exec(alt);
  return m ? m[1].toLowerCase() : 'unknown';
}

function binTypeFor(name: string): BinCollection['bin_type'] {
  if (/textile|batter|electrical|weee/i.test(name)) return 'other';
  return inferBinType(name);
}

/** Parse the calendar HTML fragment into upcoming collections (London time). */
export function parseCalendarHtml(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const seen = new Set<string>();
  const blocks = html.split(/<h3\b[^>]*>/i).slice(1);
  for (const block of blocks) {
    const end = block.search(/<\/h3>/i);
    if (end < 0) continue;
    const date = parseUkDate(decodeHtmlText(block.slice(0, end)), now);
    if (!date || date < today) continue;
    const items = block.slice(end).split(/<li\b/i).slice(1);
    for (const item of items) {
      const span = /<span[^>]*>([\s\S]*?)<\/span>/i.exec(item);
      const name = span ? decodeHtmlText(span[1]) : '';
      if (!name || seen.has(`${date}:${name}`)) continue;
      seen.add(`${date}:${name}`);
      const alt = /alt="([^"]*)"/i.exec(item)?.[1] ?? '';
      out.push({
        bin_type: binTypeFor(name),
        date,
        colour: colourFrom(alt),
        frequency: /food/i.test(name) ? 'weekly' : 'unknown',
        notes: name,
      });
    }
  }
  // Paper and mixed recycling are separate containers on the same day, so
  // dedupe on the stream name rather than on bin type.
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function openSession(): Promise<FirmstepSession> {
  const session = await acquireFirmstepSession(BASE, SERVICE, SERVICE_PATH);
  if (!session) throw new Error('Reigate and Banstead bins: could not open a form session');
  return session;
}

async function runLookup(
  session: FirmstepSession,
  lookupId: string,
  fields: Record<string, string>,
): Promise<Row[]> {
  const formValues: Record<string, { value: string }> = {};
  for (const [k, v] of Object.entries(fields)) formValues[k] = { value: v };
  const url = firmstepLookupUrl(BASE, lookupId, session);
  const res = await safeFetch(url, {
    method: 'POST',
    headers: firmstepLookupHeaders(BASE, SERVICE, session, SERVICE_PATH),
    body: JSON.stringify({ formValues: { [SECTION]: formValues } }),
    timeoutMs: 30_000,
    tag: TAG,
  });
  if (!res) throw new Error(`Reigate and Banstead bins unreachable (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`Reigate and Banstead bins HTTP ${res.status} (${redactUrl(url)})`);
  return rowsFromLookup(await res.text());
}

export const reigateBansteadAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession();
    const rows = await runLookup(session, ADDRESS_LOOKUP, { postcode_search: postcode });
    return rowsToAddresses(rows, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = str(address.uprn);
    if (!/^\d+$/.test(uprn)) throw new Error('Reigate and Banstead bins: invalid UPRN');
    const now = new Date();
    const from = londonToday(now);
    const to = new Date(Date.parse(`${from}T00:00:00Z`) + HORIZON_DAYS * DAY_MS).toISOString().slice(0, 10);
    const session = await openSession();
    const rows = await runLookup(session, CALENDAR_LOOKUP, { uprnPWB: uprn, minDate: from, maxDate: to });
    const root = str(rows[0]?.root);
    if (!root) return [];
    return parseCalendarHtml(root, now);
  },
};

export { GSS_CODE as REIGATE_BANSTEAD_GSS_CODE };
