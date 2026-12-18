/**
 * Wealden District Council bin day adapter.
 * GSS: E07000065
 *
 * Wealden's "Bin Day Search" page (www.wealden.gov.uk/recycling-and-waste/
 * bin-search/) is a WordPress widget that calls two admin-ajax actions:
 *
 *   POST /wp-admin/admin-ajax.php  action=wealden_get_properties_in_postcode
 *        postcode=<no spaces>  → { status, properties: [{ uprn, address }] }
 *        (status "incomplete"/"empty" for a partial or blank postcode)
 *   POST /wp-admin/admin-ajax.php  action=wealden_get_collections_for_uprn
 *        uprn=<uprn>           → { status, collection: { refuseCollectionDate,
 *        recyclingCollectionDate, recyclingCollectionCalendar,
 *        gardenCollectionDate, foodCollectionDate, …ScheduledDay/WeekNo } }
 *
 * Dates look like "2026-12-18T00:00:00"; each stream gives its next date.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, safeFetch } from '../parsing';

const GSS_CODE = 'E07000065';
const AJAX_URL = 'https://www.wealden.gov.uk/wp-admin/admin-ajax.php';
const REFERER = 'https://www.wealden.gov.uk/recycling-and-waste/bin-search/';
const TAG = 'wealden';

export interface WealdenProperty {
  uprn?: string | number;
  address?: string;
}

export interface WealdenCollection {
  refuseCollectionDate?: string;
  refuseScheduledWeekNo?: string;
  recyclingCollectionDate?: string;
  recyclingCollectionCalendar?: string | string[];
  recyclingScheduledWeekNo?: string;
  gardenCollectionDate?: string;
  gardenScheduledWeekNo?: string;
  foodCollectionDate?: string;
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function isoDates(v: unknown): string[] {
  const list = Array.isArray(v) ? v : [v];
  return list
    .map(x => (typeof x === 'string' ? x.trim().slice(0, 10) : ''))
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
}

export function propertiesToAddresses(props: WealdenProperty[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const p of props) {
    const uprn = String(p.uprn ?? '').trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display: String(p.address ?? '').replace(/\s+/g, ' ').trim(), postcode });
  }
  return out;
}

export function wealdenCollections(c: WealdenCollection, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const add = (
    dates: string[],
    bin_type: BinCollection['bin_type'],
    notes: string,
    frequency: BinCollection['frequency'],
  ) => {
    for (const date of dates) {
      if (date < today) continue;
      out.push({ bin_type, date, colour: 'unknown', frequency, notes });
    }
  };
  const recycling = isoDates(c.recyclingCollectionCalendar);
  add(isoDates(c.refuseCollectionDate), 'general', 'Rubbish', c.refuseScheduledWeekNo ? 'fortnightly' : 'unknown');
  add(
    recycling.length ? recycling : isoDates(c.recyclingCollectionDate),
    'recycling', 'Recycling', c.recyclingScheduledWeekNo ? 'fortnightly' : 'unknown',
  );
  add(isoDates(c.gardenCollectionDate), 'garden', 'Garden waste', c.gardenScheduledWeekNo ? 'fortnightly' : 'unknown');
  add(isoDates(c.foodCollectionDate), 'food', 'Food waste', 'weekly');
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function ajax(form: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await safeFetch(AJAX_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: REFERER,
    },
    body: new URLSearchParams(form).toString(),
    tag: TAG,
  });
  if (!res) throw new Error(`Wealden bin search unreachable (${form.action})`);
  if (!res.ok) throw new Error(`Wealden bin search HTTP ${res.status} (${form.action})`);
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new Error(`Wealden bin search: ${form.action} did not return JSON`);
  }
  if (!json || typeof json !== 'object') throw new Error(`Wealden bin search: ${form.action} unexpected response`);
  return json as Record<string, unknown>;
}

export const wealdenAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const json = await ajax({
      action: 'wealden_get_properties_in_postcode',
      postcode: postcode.replace(/\s+/g, ''),
    });
    if (json.status === 'empty' || json.status === 'incomplete') return [];
    if (json.status !== 'success' || !Array.isArray(json.properties)) {
      throw new Error('Wealden bin search: unexpected property response');
    }
    return propertiesToAddresses(json.properties as WealdenProperty[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const json = await ajax({ action: 'wealden_get_collections_for_uprn', uprn: address.uprn });
    if (json.status !== 'success' || !json.collection || typeof json.collection !== 'object') {
      throw new Error('Wealden bin search: unexpected collections response');
    }
    return wealdenCollections(json.collection as WealdenCollection);
  },
};

export { GSS_CODE as WEALDEN_GSS_CODE };
