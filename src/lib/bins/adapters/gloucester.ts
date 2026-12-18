/**
 * Gloucester City Council bin day adapter.
 * GSS: E07000081
 *
 * Gloucester's "Check your bin day" is a Granicus/Firmstep AchieveForms
 * process on gloucester-self.achieveservice.com. Every step is an apibroker
 * runLookup call (ids from the form definition, AF-Form-819eac34…):
 *
 *   auth  GET  /authapi/isauthenticated → auth-session sid
 *   1.    runLookup 57fb9bf5aa4b8 {find_postcode}   → LLPG rows
 *         { display, uprn, postcode, … } plus an "I cannot find…" row
 *   2.    runLookup 63f72ddc8ca25 {binUprn}         → Alloy container ids:
 *         RefuseId, RefuseSackId, RecyclingId, FoodId, GardenId
 *   3.    per container, a "workflow codes" lookup  → up to two round
 *         workflow ids per stream (e.g. Refuse1 / Refuse2) and schedules
 *   4.    per workflow, a "next collection" lookup  → Next<Field>DateISO
 *
 * So each stream yields its next collection date (two when a property is on
 * two rounds). Empty container ids mean the stream doesn't apply.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, normalisePostcode, redactUrl } from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupHeaders,
  firmstepLookupUrl,
  type FirmstepSession,
} from './_firmstep';

const GSS_CODE = 'E07000081';
const PORTAL = 'https://gloucester-self.achieveservice.com';
const SERVICE = 'Bins___Check_your_bin_day';
const TAG = 'gloucester';
const TIMEOUT_MS = 30_000;

const ADDRESS_LOOKUP_ID = '57fb9bf5aa4b8';
const CONTAINERS_LOOKUP_ID = '63f72ddc8ca25';

interface Stream {
  /** Container id field from step 2. */
  containerField: string;
  /** Step 3 lookup for that container. */
  workflowLookup: string;
  /** Workflow id fields from step 3 and their step 4 "next date" lookups. */
  workflows: Array<{ field: string; schedule: string; nextLookup: string }>;
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}

const STREAMS: Stream[] = [
  {
    containerField: 'RefuseId',
    workflowLookup: '63f731d2b50d7',
    workflows: [
      { field: 'Refuse1', schedule: 'Refuse_Schedule1', nextLookup: '63ca72c70c3b1' },
      { field: 'Refuse2', schedule: 'Refuse_Schedule2', nextLookup: '63f8d0e552216' },
    ],
    bin_type: 'general', colour: 'black', label: 'Black bin',
  },
  {
    containerField: 'RefuseSackId',
    workflowLookup: '640b19496f299',
    workflows: [
      { field: 'Refuse_Sack1', schedule: 'Refuse_Sack_Schedule', nextLookup: '640b1a2ad1e75' },
      { field: 'Refuse_Sack2', schedule: 'Refuse_Sack_Schedule2', nextLookup: '6450dee4161c8' },
    ],
    bin_type: 'general', colour: 'black', label: 'Refuse sacks',
  },
  {
    containerField: 'RecyclingId',
    workflowLookup: '63f89f73018c0',
    workflows: [
      { field: 'Recycling1', schedule: 'Recycling_Schedule1', nextLookup: '63cfcf4756b5d' },
      { field: 'Recycling2', schedule: 'Recycling_Schedule2', nextLookup: '63fca080e1e30' },
    ],
    bin_type: 'recycling', colour: 'unknown', label: 'Recycling',
  },
  {
    containerField: 'FoodId',
    workflowLookup: '63f8a11714712',
    workflows: [
      { field: 'Food1', schedule: 'Food_Schedule1', nextLookup: '63cfcf8ac7877' },
      { field: 'Food2', schedule: 'Food_Schedule2', nextLookup: '63fca11534482' },
    ],
    bin_type: 'food', colour: 'unknown', label: 'Food waste',
  },
  {
    containerField: 'GardenId',
    workflowLookup: '63f8a15776b5d',
    workflows: [
      { field: 'Garden1', schedule: 'Garden_Schedule1', nextLookup: '63cfcfc1c486c' },
      { field: 'Garden2', schedule: 'Garden_Schedule2', nextLookup: '63fca0c5ef92e' },
    ],
    bin_type: 'garden', colour: 'green', label: 'Green bin (garden waste)',
  },
];

type Row = Record<string, unknown>;

export interface GloucesterAddressRow {
  display?: string;
  uprn?: string;
  postcode?: string;
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
}

/** rows_data comes back as an object keyed by index or uprn, or as an array. */
function rowsOf(json: unknown): Row[] | null {
  const transformed = (json as { integration?: { transformed?: { rows_data?: unknown } } })
    ?.integration?.transformed;
  if (!transformed || typeof transformed !== 'object') return null;
  const rows = transformed.rows_data;
  if (Array.isArray(rows)) return rows as Row[];
  if (rows && typeof rows === 'object') return Object.values(rows as Record<string, Row>);
  return [];
}

export function addressRowsToAddresses(rows: GloucesterAddressRow[], postcode: string): BinAddress[] {
  const want = postcode.replace(/\s+/g, '').toUpperCase();
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    const uprn = str(r.uprn);
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    // The lookup also matches street names; keep the postcode's own rows.
    if (str(r.postcode).replace(/\s+/g, '').toUpperCase() !== want) continue;
    seen.add(uprn);
    out.push({ uprn, display: str(r.display), postcode });
  }
  return out;
}

/** A collection from one "next collection" row, or null if past or missing. */
export function nextDateToCollection(
  row: Row | undefined,
  field: string,
  stream: Pick<Stream, 'bin_type' | 'colour' | 'label'>,
  schedule: string,
  now: Date = new Date(),
): BinCollection | null {
  if (!row) return null;
  // e.g. NextRefuse1DateISO; sack rounds drop the underscore (NextRefuseSack1DateISO).
  const key = `Next${field}DateISO` in row
    ? `Next${field}DateISO`
    : Object.keys(row).find(k => /^Next\w*DateISO$/.test(k));
  const iso = key ? str(row[key]).slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso < londonToday(now)) return null;
  return {
    bin_type: stream.bin_type,
    date: iso,
    colour: stream.colour,
    frequency: /weekly/i.test(schedule) && !/week\s*\d/i.test(schedule)
      ? 'weekly'
      : /week\s*[12]/i.test(schedule) ? 'fortnightly' : 'unknown',
    notes: stream.label,
  };
}

async function runLookup(
  session: FirmstepSession,
  lookupId: string,
  fields: Record<string, string>,
): Promise<Row[]> {
  const url = firmstepLookupUrl(PORTAL, lookupId, session);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { ...firmstepLookupHeaders(PORTAL, SERVICE, session), 'User-Agent': BROWSER_UA },
      body: JSON.stringify({
        formValues: {
          'Section 1': Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v }])),
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`Gloucester bins lookup ${lookupId} unreachable (${redactUrl(url)}): ${String(err)}`);
  }
  if (!res.ok) throw new Error(`Gloucester bins lookup ${lookupId} HTTP ${res.status}`);
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new Error(`Gloucester bins lookup ${lookupId}: response was not JSON`);
  }
  const rows = rowsOf(json);
  if (rows === null) throw new Error(`Gloucester bins lookup ${lookupId}: unexpected response`);
  return rows;
}

async function session(): Promise<FirmstepSession> {
  const s = await acquireFirmstepSession(PORTAL, SERVICE);
  if (!s) throw new Error('Gloucester bins: could not start a portal session');
  return s;
}

async function streamCollections(
  s: FirmstepSession,
  stream: Stream,
  containerId: string,
): Promise<BinCollection[]> {
  const [codes] = await runLookup(s, stream.workflowLookup, { [stream.containerField]: containerId });
  if (!codes) return [];
  const found = await Promise.all(
    stream.workflows.map(async ({ field, schedule: scheduleField, nextLookup }) => {
      const workflow = str(codes[field]);
      if (!workflow) return null;
      const schedule = str(codes[scheduleField]);
      const [row] = await runLookup(s, nextLookup, { [field]: workflow });
      return nextDateToCollection(row, field, stream, schedule);
    }),
  );
  return found.filter((c): c is BinCollection => c !== null);
}

export const gloucesterAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const rows = await runLookup(await session(), ADDRESS_LOOKUP_ID, { find_postcode: postcode });
    return addressRowsToAddresses(rows as GloucesterAddressRow[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const s = await session();
    const [containers] = await runLookup(s, CONTAINERS_LOOKUP_ID, { binUprn: address.uprn });
    if (!containers) return [];
    const perStream = await Promise.all(
      STREAMS.map(stream => {
        const id = str(containers[stream.containerField]);
        return id ? streamCollections(s, stream, id) : Promise.resolve([]);
      }),
    );
    const seen = new Set<string>();
    return perStream
      .flat()
      .filter(c => {
        const key = `${c.date}:${c.notes}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  },
};

export { GSS_CODE as GLOUCESTER_GSS_CODE };
