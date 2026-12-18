/**
 * Harlow Council bin day adapter.
 * GSS: E07000073
 *
 * Harlow's "Check your bin day" link opens its AchieveForms (Granicus/
 * Firmstep) self-service portal, selfserve.harlow.gov.uk. The collections
 * custom page embeds an address-picker form whose only integration is an
 * apibroker lookup, and the page itself renders the schedule for a UPRN:
 *
 *   1. GET  /authapi/isauthenticated → auth-session id + cookies
 *   2. POST /apibroker/runLookup?id=5a6b2c8861aaf  { postcode_search }
 *        → rows { uprn, display, postcode, … }
 *   3. GET  /appshost/firmstep/self/apps/custompage/bincollectionsecho?uprn=…
 *        → HTML rows: image alt ("Domestic Refuse Collection"), a label
 *          ("Non-Recycling") and dates like "Wed - 23 Dec 2026".
 *
 * Only the lookup is run and the page read; the address form is never
 * submitted.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import {
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { achieveRows, achieveStr, openAchieveSession, runAchieveLookup, type AchieveRow } from './_achieve-lookup';

const GSS_CODE = 'E07000073';
const PORTAL = 'https://selfserve.harlow.gov.uk';
const ADDRESS_LOOKUP_ID = '5a6b2c8861aaf';
const ADDRESS_SECTION = 'Section 1';
const COLLECTIONS_URL = `${PORTAL}/appshost/firmstep/self/apps/custompage/bincollectionsecho`;
const TAG = 'Harlow';

export function rowsToAddresses(rows: AchieveRow[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = achieveStr(r.uprn);
    const display = achieveStr(r.display).replace(/\s+/g, ' ');
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    const pc = achieveStr(r.postcode);
    out.push({ uprn, display, postcode: pc ? normalisePostcode(pc) : postcode });
  }
  return out;
}

function text(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

function typeFor(label: string, alt: string): BinCollection['bin_type'] {
  const both = `${alt} ${label}`;
  if (/non.?recycl|refuse|rubbish|general/i.test(both)) return 'general';
  return inferBinType(both);
}

// The page shows bin images, not colours, so colour is left unknown.
const COLOUR = 'unknown';

/**
 * Upcoming collections from the custom page. Returns null when the page
 * isn't the collections summary at all.
 */
export function parseCollectionsPage(html: string, now: Date = new Date()): BinCollection[] | null {
  if (!/accounts-summary|Account_Bins_Summary/i.test(html)) return null;
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  const rowRe = /<div class="row collectionsrow">([\s\S]*?)(?=<div class="row collectionsrow|<\/content>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(html))) {
    const row = m[1];
    const alt = /<img[^>]*\balt="([^"]*)"/i.exec(row)?.[1] ?? '';
    const cells = [...row.matchAll(/<div class="col-[^"]*">([\s\S]*?)<\/div>/gi)].map(c => c[1]);
    if (cells.length < 3) continue;
    const label = text(cells[1]);
    if (!label) continue;
    const bin_type = typeFor(label, alt);
    for (const part of cells[2].split(/<br\s*\/?>/i)) {
      const d = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(text(part));
      const date = d ? parseUkDate(`${d[1]} ${d[2]} ${d[3]}`, now) : null;
      if (!date || date < today) continue;
      out.push({ bin_type, date, colour: COLOUR, frequency: 'unknown', notes: label });
    }
  }
  return dedupeCollections(out).sort(
    (a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type),
  );
}

export const harlowAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    // Both calls run every response through assertNotBlocked.
    const session = await openAchieveSession(PORTAL, TAG);
    const body = await runAchieveLookup(PORTAL, TAG, session, ADDRESS_LOOKUP_ID, ADDRESS_SECTION, {
      postcode_search: postcode,
    });
    return rowsToAddresses(achieveRows(body), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Harlow: invalid UPRN');
    const url = `${COLLECTIONS_URL}?${new URLSearchParams({ language: 'en', uprn })}`;
    const res = await safeFetch(url, { tag: 'harlow' });
    if (!res) throw new Error('Harlow: collections page did not answer');
    if (!res.ok) throw new Error(`Harlow: collections page HTTP ${res.status} (${redactUrl(url)})`);
    const collections = parseCollectionsPage(await res.text());
    if (!collections) throw new Error('Harlow: unexpected collections page');
    return collections;
  },
};

export { GSS_CODE as HARLOW_GSS_CODE };
