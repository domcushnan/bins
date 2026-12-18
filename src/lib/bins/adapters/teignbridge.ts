/**
 * Teignbridge District Council bin day adapter.
 * GSS: E07000045
 *
 * The "When are my bins and boxes collected?" page on teignbridge.gov.uk uses
 * the same JSON address finder as East Devon (see _devon-address-finder), then
 * loads the schedule from an Umbraco surface controller:
 *
 *   1. GET /repositories/hidden-pages/address-finder/?qtype=bins&term={postcode}
 *      → [{ label, UPRN, ... }]
 *   2. GET /umbraco/surface/bincollection/GetCollections?uprn={uprn}&address={label}
 *      → an HTML fragment: one <h3 class="binCollectionH3">22 December 2026
 *        <span>Tuesday</span></h3> per collection day, followed by a
 *        <div class="binInfoContainer"> with one binInfoLine per container
 *        ("Food waste container", "Black box", "Refuse - black bin", ...).
 *
 * Several recycling containers (black box, green box, paper sack) go out on
 * the same day; they are merged into one recycling entry per date.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { parseUkDate, redactUrl, safeFetch } from '../parsing';
import { devonFinderLookup, londonToday, stripTags } from './_devon-address-finder';

const GSS_CODE = 'E07000045';
const HOST = 'www.teignbridge.gov.uk';
const COLLECTIONS_URL = `https://${HOST}/umbraco/surface/bincollection/GetCollections`;
const TAG = 'teignbridge';

export function classifyTeignbridge(label: string): Pick<BinCollection, 'bin_type' | 'colour'> {
  const l = label.toLowerCase();
  if (/food/.test(l)) return { bin_type: 'food', colour: 'unknown' };
  if (/garden/.test(l)) return { bin_type: 'garden', colour: /green/.test(l) ? 'green' : 'unknown' };
  if (/refuse|rubbish|general/.test(l)) return { bin_type: 'general', colour: /black/.test(l) ? 'black' : 'unknown' };
  if (/black box/.test(l)) return { bin_type: 'recycling', colour: 'black' };
  if (/green box/.test(l)) return { bin_type: 'recycling', colour: 'green' };
  if (/paper|card|recycl|box|sack|cans|plastic|textile/.test(l)) return { bin_type: 'recycling', colour: 'unknown' };
  if (/glass/.test(l)) return { bin_type: 'glass', colour: 'unknown' };
  return { bin_type: 'other', colour: 'unknown' };
}

/** Parse the GetCollections fragment. */
export function parseTeignbridgeCollections(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const byKey = new Map<string, BinCollection>();
  const heads = [...html.matchAll(/<h3[^>]*class="[^"]*binCollectionH3[^"]*"[^>]*>([\s\S]*?)<\/h3>/gi)];
  heads.forEach((h, i) => {
    const dateText = stripTags(h[1].replace(/<span[\s\S]*?<\/span>/gi, ' '));
    const date = parseUkDate(dateText, now);
    if (!date || date < today) return;
    const end = i + 1 < heads.length ? heads[i + 1].index! : html.length;
    const block = html.slice(h.index! + h[0].length, end);
    for (const line of block.matchAll(/<div[^>]*class="[^"]*binInfoLine[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)) {
      const label = stripTags(line[1]);
      if (!label) continue;
      const { bin_type, colour } = classifyTeignbridge(label);
      const key = `${date}:${bin_type}`;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.notes?.includes(label)) existing.notes = `${existing.notes}, ${label}`;
        if (existing.colour !== colour) existing.colour = 'unknown';
        continue;
      }
      byKey.set(key, { bin_type, date, colour, frequency: 'unknown', notes: label });
    }
  });
  return [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export const teignbridgeAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    return devonFinderLookup(HOST, postcode, 'Teignbridge');
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const url = new URL(COLLECTIONS_URL);
    url.searchParams.set('uprn', address.uprn);
    url.searchParams.set('address', address.display);
    const res = await safeFetch(url.toString(), { tag: TAG });
    if (!res || !res.ok) {
      throw new Error(`Teignbridge collections HTTP ${res?.status ?? 'no response'} (${redactUrl(url)})`);
    }
    const html = await res.text();
    if (!/binCollectionH3|findOutH2/i.test(html)) {
      throw new Error('Teignbridge collections: unexpected response');
    }
    return parseTeignbridgeCollections(html);
  },
};

export { GSS_CODE as TEIGNBRIDGE_GSS_CODE };
