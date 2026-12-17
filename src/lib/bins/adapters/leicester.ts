/**
 * Leicester City Council bin day adapter.
 * GSS: E06000016
 *
 * Leicester's collections are run by Biffa. Their public page
 * (biffaleicester.co.uk/services/waste-collection-days/) calls the WordPress
 * admin-ajax endpoint twice, form-encoded POSTs to the same URL:
 *
 *   1. action=get_uprn_api    + postcode
 *      → { anyType: [{ UPRNID, UPRNAddress, Authority }] }
 *   2. action=get_details_api + uprn (12-digit, zero-padded)
 *      → { anyType: [{ ServiceModeDesc, ServiceDays, ServiceDueDate: "dd/mm/yy",
 *                      ServiceFrequency: "7", ... }] }
 *
 * The service is a SOAP bridge: when there is exactly one row, `anyType` is
 * a single object rather than a one-element array, and when there are none it
 * is missing (`{}`). Both calls must accept all three shapes.
 *
 * Each service gives only its next due date, so a schedule is that date per
 * service (a flat may have two refuse days a week, giving two rows).
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, inferBinType, normalisePostcode, safeFetch } from '../parsing';

export const GSS_CODE = 'E06000016';

const SITE = 'https://biffaleicester.co.uk';
const AJAX_URL = `${SITE}/wp-admin/admin-ajax.php`;
const TAG = 'leicester';

export interface BiffaAddressRow {
  UPRNID?: string | number;
  UPRNAddress?: string;
}

export interface BiffaServiceRow {
  ServiceModeDesc?: string;
  ServiceDays?: string;
  ServiceDueDate?: string;
  ServiceFrequency?: string | number;
}

/** `anyType` as a list, whether the service sent an array, one object or nothing. */
export function asRows<T>(json: unknown): T[] {
  const anyType = (json as { anyType?: unknown } | null)?.anyType;
  if (anyType == null) return [];
  if (Array.isArray(anyType)) return anyType as T[];
  return typeof anyType === 'object' ? [anyType as T] : [];
}

function tryParseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

export function rowsToAddresses(rows: BiffaAddressRow[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    const uprn = String(r.UPRNID ?? '').replace(/\D/g, '');
    const display = String(r.UPRNAddress ?? '').replace(/\s+/g, ' ').trim();
    if (!uprn || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** "dd/mm/yy" (or dd/mm/yyyy) → "YYYY-MM-DD"; null when not a real date. */
export function parseBiffaDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const month = Number(m[2]);
  const day = Number(m[1]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

function frequencyFor(raw: BiffaServiceRow['ServiceFrequency']): BinCollection['frequency'] {
  const days = Number(raw);
  if (days === 7) return 'weekly';
  if (days === 14) return 'fortnightly';
  if (days >= 28 && days <= 31) return 'monthly';
  return 'unknown';
}

/** Black wheelie bin for rubbish, orange sacks for recycling (Biffa's own page). */
function colourFor(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'black';
    case 'recycling': return 'orange';
    case 'garden': return 'brown';
    default: return 'unknown';
  }
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
}

export function servicesToCollections(rows: BiffaServiceRow[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const r of rows) {
    const desc = String(r.ServiceModeDesc ?? '').trim();
    const date = parseBiffaDate(String(r.ServiceDueDate ?? ''));
    if (!desc || !date || date < today) continue;
    // "Refuse" is Leicester's word for the general-waste bin.
    const bin_type = /refuse/i.test(desc) ? 'general' : inferBinType(desc);
    out.push({
      bin_type,
      date,
      colour: colourFor(bin_type),
      frequency: frequencyFor(r.ServiceFrequency),
      notes: desc,
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return dedupeCollections(out);
}

async function postAjax(params: Record<string, string>): Promise<unknown> {
  const res = await safeFetch(AJAX_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      Origin: SITE,
      Referer: `${SITE}/services/waste-collection-days/`,
    },
    body: new URLSearchParams(params).toString(),
    tag: TAG,
  });
  if (!res) return null;
  if (!res.ok) {
    console.warn(`[${TAG}] HTTP ${res.status} for ${params.action}`);
    return null;
  }
  return tryParseJson(await res.text());
}

export const leicesterAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const json = await postAjax({ action: 'get_uprn_api', postcode: pc });
    return rowsToAddresses(asRows<BiffaAddressRow>(json), pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).replace(/\D/g, '');
    if (!uprn) return [];
    const json = await postAjax({ action: 'get_details_api', uprn: uprn.padStart(12, '0') });
    return servicesToCollections(asRows<BiffaServiceRow>(json));
  },
};

export { GSS_CODE as LEICESTER_GSS_CODE };
