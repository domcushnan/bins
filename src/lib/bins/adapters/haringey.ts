/**
 * London Borough of Haringey bin day adapter.
 * GSS: E09000014
 *
 * wastecollections.haringey.gov.uk was rebuilt in late 2026 as a Next.js
 * "Resident Service Portal" (the old /property/ form now 404s). The app
 * calls two JSON endpoints:
 *
 *   1. POST /api/getPropertySearch {councilId: "45", searchQuery: postcode}
 *        → { message: "OK", data: [{ name, postcode, id, uprn }] }
 *   2. POST /api/getCollectionDays {pointId: id, pointType: "PointAddress", councilId: "45"}
 *        → { activeServices: [{ serviceName, scheduleDescription,
 *              serviceSchedules: [{ currentScheduledDate, coreStateName }] }] }
 *
 * The portal's own property id (`id`, not the UPRN) is what step 2 needs, so
 * that is what we store in BinAddress.uprn.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E09000014';

const BASE_URL = 'https://wastecollections.haringey.gov.uk';
const COUNCIL_ID = '45';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl|dmr/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/non.recycl|refuse|rubbish|domestic|general|residual|black/i, 'general'],
];

const COLOUR_BY_TYPE: Record<BinCollection['bin_type'], string> = {
  general: 'black',
  recycling: 'green',
  food: 'teal',
  garden: 'brown',
  glass: 'unknown',
  clinical: 'unknown',
  other: 'unknown',
};

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

function inferFrequency(text: string): BinCollection['frequency'] {
  if (/fortnight/i.test(text)) return 'fortnightly';
  if (/month/i.test(text)) return 'monthly';
  if (/every|weekly/i.test(text)) return 'weekly';
  return 'unknown';
}

/** ISO timestamp → YYYY-MM-DD in UK local time. */
function toLondonDate(ts: string): string | null {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

interface SearchResponse {
  message?: string;
  data?: Array<{ name?: string; postcode?: string; id?: string | number; uprn?: string | number }>;
}

interface CollectionResponse {
  activeServices?: Array<{
    serviceName?: string;
    serviceAltText?: string;
    taskTypeName?: string;
    scheduleDescription?: string;
    serviceSchedules?: Array<{ currentScheduledDate?: string; coreStateName?: string }>;
  }>;
}

export function parseHaringeyAddresses(text: string, postcode: string): BinAddress[] {
  let data: SearchResponse;
  try { data = JSON.parse(text) as SearchResponse; } catch { return []; }
  if (!Array.isArray(data.data)) return [];
  return data.data
    .filter(a => a.id != null && a.name)
    .map(a => ({ uprn: String(a.id), display: String(a.name).trim(), postcode }));
}

export function parseHaringeyCollections(text: string, now: Date = new Date()): BinCollection[] {
  let data: CollectionResponse;
  try { data = JSON.parse(text) as CollectionResponse; } catch { return []; }
  if (!Array.isArray(data.activeServices)) return [];

  const today = toLondonDate(now.toISOString())!;
  const out: BinCollection[] = [];
  for (const svc of data.activeServices) {
    const label = svc.serviceName || svc.taskTypeName || svc.serviceAltText || '';
    const bin_type = inferBinType(`${label} ${svc.taskTypeName ?? ''} ${svc.serviceAltText ?? ''}`);
    const frequency = inferFrequency(svc.scheduleDescription ?? '');
    for (const sched of svc.serviceSchedules ?? []) {
      if (!sched.currentScheduledDate) continue;
      const date = toLondonDate(sched.currentScheduledDate);
      if (!date || date < today) continue;
      out.push({ bin_type, date, colour: COLOUR_BY_TYPE[bin_type], frequency, notes: label });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

function jsonPost(body: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(body),
  };
}

export const haringeyAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => `${BASE_URL}/api/getPropertySearch`,
  addressRequestInit: (postcode) => jsonPost({ councilId: COUNCIL_ID, searchQuery: postcode }),
  parseAddresses: parseHaringeyAddresses,

  collectionUrl: () => `${BASE_URL}/api/getCollectionDays`,
  collectionRequestInit: (address) =>
    jsonPost({ pointId: address.uprn, pointType: 'PointAddress', councilId: COUNCIL_ID }),
  parseCollections: (text) => parseHaringeyCollections(text),

  baseHeaders: { 'Origin': BASE_URL, 'Referer': `${BASE_URL}/recycling-rubbish/property-search` },
  dedupe: false,
});
