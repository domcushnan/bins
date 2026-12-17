/**
 * Walsall Metropolitan Borough Council bin day adapter.
 * GSS: E08000030
 *
 * Multi-step HTML API on cag.walsall.gov.uk — uses the new async
 * parseCollections support in htmlScrapeAdapter to do N+1 nested fetches:
 *   1. POST /BinCollections/GetPremises with postcode → HTML address list
 *   2. (in parseCollections) GET /BinCollections/GetBins?uprn={uprn}
 *      → HTML with /BinCollections/Details?roundname=...&bintype=... links.
 *   3. For each bin type entry, GET /BinCollections/Details?... and parse
 *      either the `var modelData = [...]` JSON timestamps or <td>DD/MM/YYYY</td>.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections, safeFetch } from '../parsing';

const GSS_CODE = 'E08000030';
const BASE_URL = 'https://cag.walsall.gov.uk';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|brown\s*bin/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|residual|refuse|black|grey\s*bin|rubbish/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/green\s*bin/i, 'green'],
  [/grey\s*bin/i, 'grey'],
  [/brown\s*bin/i, 'brown'],
  [/blue\s*bin/i, 'blue'],
  [/black\s*bin/i, 'black'],
  [/recycl/i, 'green'],
  [/general|residual|refuse/i, 'grey'],
  [/garden/i, 'brown'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

function parseDate(raw: string): string | null {
  const ukMatch = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (ukMatch) {
    return `${ukMatch[3]}-${ukMatch[2].padStart(2, '0')}-${ukMatch[1].padStart(2, '0')}`;
  }
  const msMatch = raw.match(/Date\((\d+)\)/);
  if (msMatch) {
    const d = new Date(Number(msMatch[1]));
    if (!isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }
  return null;
}

interface BinEntry { roundname: string; bintype: string }

function parseBinEntries(html: string): BinEntry[] {
  const entries: BinEntry[] = [];
  const re = /href="\/BinCollections\/Details\?roundname=([^&"]+)&(?:amp;)?bintype=([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    entries.push({
      roundname: decodeURIComponent(m[1]),
      bintype: decodeURIComponent(m[2]),
    });
  }
  return entries;
}

function parseDatesPage(html: string): string[] {
  const dates: string[] = [];
  const modelMatch = html.match(/var modelData = (\[[\s\S]*?\]);/);
  if (modelMatch) {
    try {
      const items = JSON.parse(modelMatch[1]) as Array<{ firstdate?: string }>;
      for (const item of items) {
        if (item.firstdate) {
          const iso = parseDate(item.firstdate);
          if (iso) dates.push(iso);
        }
      }
    } catch { /* fall through */ }
  }
  if (dates.length === 0) {
    const tdRe = /<td[^>]*>\s*(\d{1,2}\/\d{1,2}\/\d{4})\s*<\/td>/gi;
    let m: RegExpExecArray | null;
    while ((m = tdRe.exec(html)) !== null) {
      const iso = parseDate(m[1]);
      if (iso) dates.push(iso);
    }
  }
  return dates;
}

export const walsallAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => `${BASE_URL}/BinCollections/GetPremises`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `postcode=${encodeURIComponent(postcode)}`,
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const re = /href="\/BinCollections\/GetBins\?uprn=(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const display = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (m[1] && display) out.push({ uprn: m[1], display, postcode });
    }
    return out;
  },

  // Step 2: factory fetches /GetBins?uprn=... (returns links to per-bin Details pages).
  collectionUrl: (address) =>
    `${BASE_URL}/BinCollections/GetBins?uprn=${encodeURIComponent(address.uprn)}`,
  parseCollections: async (html): Promise<BinCollection[]> => {
    const binEntries = parseBinEntries(html);
    if (binEntries.length === 0) return [];

    const out: BinCollection[] = [];
    // Step 3 (nested): for each bin entry, fetch its Details page.
    for (const entry of binEntries) {
      const params = new URLSearchParams({
        roundname: entry.roundname,
        bintype: entry.bintype,
      });
      // Same request headers as the other steps (safeFetch adds the app's
      // standard User-Agent); without one the council's firewall answers 403.
      const res = await safeFetch(`${BASE_URL}/BinCollections/Details?${params}`, {
        headers: {
          'Accept': 'text/html,application/xhtml+xml,*/*;q=0.9',
          'Referer': `${BASE_URL}/bincollections`,
        },
        tag: 'WalsallAdapter:details',
      });
      if (!res || !res.ok) continue;
      const detailsHtml = await res.text().catch(() => '');

      const bin_type = inferBinType(entry.bintype);
      const colour = inferColour(entry.bintype);
      const frequency: BinCollection['frequency'] =
        bin_type === 'general' ? 'weekly' : 'fortnightly';

      for (const date of parseDatesPage(detailsHtml)) {
        out.push({ bin_type, date, colour, frequency, notes: entry.bintype });
      }
    }
    // The dates page lists the whole round, including collections already gone.
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    return dedupeCollections(out.filter(c => c.date >= today));
  },

  baseHeaders: { 'Referer': `${BASE_URL}/bincollections` },
  dedupe: false,
});

export { GSS_CODE as WALSALL_GSS_CODE };
