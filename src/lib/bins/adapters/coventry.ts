/**
 * Coventry City Council bin day adapter.
 * GSS: E08000026
 *
 * Coventry's bin-day "calendar" is street-based, not address-based — every
 * directory record on /directory-record/{id}/{slug} covers one round
 * (e.g. "<street name> 256-594") and serves dozens of postcodes.
 *
 * ## Address-discovery path (rewritten 2026-05-24)
 *
 * The previous implementation queried postcodes.io for a `thoroughfare`
 * field per postcode and used the returned street as the directory search
 * keyword. That field is **null for every Coventry postcode** (verified
 * CV1-CV6 across multiple radii via `/postcodes/{pc}/nearest`), so the
 * adapter always fell through to its outcode-as-keyword fallback ("CV1"),
 * which doesn't match any directory record — net effect: zero addresses
 * for every Coventry postcode.
 *
 * Replacement: a hardcoded outcode -> representative street map for the
 * eight Coventry outcodes that the council's bin-day directory covers
 * (CV1-CV8). The street is chosen as the longest / most-served road in
 * each outcode so that one directory search per outcode yields multiple
 * round records. Users still pick their specific round from the list of
 * results.
 *
 * This is the most maintainable choice of the three options considered:
 *   1. Coventry's own postcode -> address lookup — **does not exist**
 *      (autocomplete / postcode-lookup endpoints all 404).
 *   2. Progressive search variations — would require N requests per
 *      postcode with unpredictable hit rates.
 *   3. Hardcoded outcode -> street map (what we do) — 8 static rows of
 *      data, no third-party dependency, deterministic; needs an update
 *      only if Coventry retires a street from its bin-round register
 *      (effectively never, in practice).
 *
 * Postcodes.io is still consulted for **validation** of the postcode
 * (must be in the `Coventry` admin district) — we just no longer rely on
 * its `thoroughfare` field.
 *
 * ## Collection-lookup path (unchanged)
 *
 *   GET /directory-record/{id}/{slug}      → extracts the
 *     {Day}{Slot}bincollectioncalendar URL
 *   GET that calendar URL                  → HTML <p> lines like
 *     "Tuesday 5 May: green-lidded (rubbish) bin"
 *
 * Coventry does not have a separate food bin — food goes in green-lidded.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { BROWSER_UA, normalisePostcode } from '../parsing';

export const COVENTRY_GSS_CODE = 'E08000026';
const GSS_CODE = COVENTRY_GSS_CODE;
const BASE_URL = 'https://www.coventry.gov.uk';

/**
 * Outcode -> representative street keyword that the council directory
 * (`directoryID=82`) returns multiple round records for.
 *
 * Picked by manual test on 2026-05-24:
 *   - each street has >=1 directory-record hit
 *   - streets are arterial / well-known to maximise chance of relevance
 *     for any postcode in the outcode
 *
 * Update this table only if Coventry's bin-round register changes — the
 * street list itself is stable.
 */
const OUTCODE_TO_STREET: Record<string, string> = {
  CV1: 'Spon Street',
  CV2: 'Walsgrave Road',
  CV3: 'London Road',
  CV4: 'Sir Henry Parkes Road',
  CV5: 'Allesley Old Road',
  CV6: 'Foleshill Road',
  CV7: 'Tamworth Road',
  CV8: 'Kenilworth Road',
};

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/blue.lidded|recycl/i, 'recycling'],
  [/brown.lidded|garden/i, 'garden'],
  [/green.lidded|rubbish|general/i, 'general'],
  [/glass/i, 'glass'],
  [/food/i, 'food'],
];

function inferBinType(raw: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(raw)) return type;
  return 'other';
}

function inferColour(raw: string): string {
  if (/blue.lidded/i.test(raw)) return 'blue';
  if (/green.lidded/i.test(raw)) return 'green';
  if (/brown.lidded/i.test(raw)) return 'brown';
  if (/recycl/i.test(raw)) return 'blue';
  if (/rubbish|general/i.test(raw)) return 'green';
  if (/garden/i.test(raw)) return 'brown';
  return 'unknown';
}

function guessYear(day: number, monthStr: string): string {
  const now = new Date();
  const mo = parseInt(monthStr, 10);
  const candidate = new Date(now.getFullYear(), mo - 1, day);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return candidate < today ? String(now.getFullYear() + 1) : String(now.getFullYear());
}

function parseCovDate(raw: string): string | null {
  const m = raw.replace(/ /g, ' ').match(/(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?/);
  if (!m) return null;
  const moNum = MONTHS[m[2].toLowerCase()];
  if (!moNum) return null;
  const year = m[3] ?? guessYear(Number(m[1]), moNum);
  return `${year}-${moNum}-${m[1].padStart(2, '0')}`;
}

function parseCalendarPage(html: string): BinCollection[] {
  const collections: BinCollection[] = [];
  const parasRe = /<p>([\s\S]*?)<\/p>/gi;
  let pm: RegExpExecArray | null;

  while ((pm = parasRe.exec(html)) !== null) {
    const paraText = pm[1].replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, '');
    const lineRe =
      /(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+(\d+\s*(?:&nbsp;|\s)*[A-Za-z]+)(?:\s*\d{4})?:\s*([^\n]+)/gi;
    let lm: RegExpExecArray | null;
    while ((lm = lineRe.exec(paraText)) !== null) {
      const iso = parseCovDate(lm[1].replace(/&nbsp;/g, ' ').trim());
      if (!iso) continue;

      for (const seg of lm[2].split(/\s+and\s+/i)) {
        const segClean = seg.trim();
        if (!segClean) continue;
        collections.push({
          bin_type: inferBinType(segClean),
          date: iso,
          colour: inferColour(segClean),
          frequency: 'weekly',
          notes: segClean,
        });
      }
    }
  }

  const seen = new Set<string>();
  return collections.filter(c => {
    const key = `${c.date}:${c.bin_type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * POST a keyword to the council's directory search and parse the
 * `<a href="/directory-record/{id}/{slug}">` hits out of the HTML.
 *
 * The directory endpoint requires multipart/form-data and only returns
 * results on POST (GET ?keywords=… returns the empty search page).
 */
async function searchStreets(
  keyword: string,
): Promise<Array<{ recordId: string; slug: string; display: string }>> {
  const fd = new FormData();
  fd.append('directoryID', '82');
  fd.append('showInMap', '');
  fd.append('keywords', keyword);

  const res = await fetch(`${BASE_URL}/directory/search`, {
    method: 'POST',
    headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,*/*;q=0.9' },
    body: fd,
  }).catch(() => null);
  if (!res || !res.ok) return [];

  const html = await res.text().catch(() => '');
  const out: Array<{ recordId: string; slug: string; display: string }> = [];
  const re = /href="\/directory-record\/(\d+)\/([\w-]+)"/gi;
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const recordId = m[1];
    if (seen.has(recordId)) continue;
    seen.add(recordId);
    out.push({
      recordId,
      slug: m[2],
      display: m[2].replace(/-/g, ' ').replace(/\s+/g, ' ').trim(),
    });
  }
  return out;
}

/**
 * Validate that a postcode belongs to Coventry via postcodes.io.
 * (We deliberately do NOT use its `thoroughfare` field — it's null for
 * every CV postcode. See module doc-comment.)
 */
async function isCoventryPostcode(pc: string): Promise<boolean> {
  const res = await fetch(
    `https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`,
    { headers: { 'User-Agent': BROWSER_UA } },
  ).catch(() => null);
  if (!res?.ok) return true; // fail open — postcodes.io down shouldn't block lookups
  const data = (await res.json().catch(() => null)) as
    { result?: { admin_district?: string } } | null;
  if (!data?.result?.admin_district) return true;
  return data.result.admin_district.toLowerCase() === 'coventry';
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  // Address lookup is overridden below — the htmlScrapeAdapter just provides
  // collection-lookup plumbing.
  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (address) => {
    const slug = address.display.toLowerCase()
      .replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-';
    return `${BASE_URL}/directory-record/${address.uprn}/${slug}`;
  },
  collectionRequestInit: () => ({
    headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,*/*;q=0.9' },
  }),
  parseCollections: async (recordHtml): Promise<BinCollection[]> => {
    const calMatch = recordHtml.match(
      /href="(https:\/\/www\.coventry\.gov\.uk\/[A-Za-z]+bincollectioncalendar[^"]*)"/i,
    );
    if (!calMatch) return [];

    const calRes = await fetch(calMatch[1], {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,*/*;q=0.9' },
    }).catch(() => null);
    if (!calRes || !calRes.ok) return [];

    return parseCalendarPage(await calRes.text().catch(() => ''));
  },

  dedupe: false,
});

export const coventryAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);

    if (!(await isCoventryPostcode(pc))) return [];

    const outcode = pc.split(' ')[0].toUpperCase();
    const street = OUTCODE_TO_STREET[outcode];
    if (!street) {
      // Unknown CV outcode — fall back to outcode as keyword. Cheap, may
      // still hit if the outcode happens to be in a street name.
      const fallback = await searchStreets(outcode);
      return fallback.slice(0, 10).map(s => ({
        uprn: s.recordId,
        display: s.display.replace(/\b\w/g, c => c.toUpperCase()),
        postcode: pc,
      }));
    }

    const found = await searchStreets(street);
    return found.slice(0, 10).map(s => ({
      uprn: s.recordId,
      display: s.display.replace(/\b\w/g, c => c.toUpperCase()),
      postcode: pc,
    }));
  },
  getCollections: collectionImpl.getCollections,
};
