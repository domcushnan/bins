/**
 * Shetland Islands Council bin day adapter.
 * GSS: S12000027
 *
 * Jadu CMS directory of settlements (id 12), with collection schedules
 * stated as day-of-week per settlement record.
 *
 *   Address: needs postcodes.io for locality, then iterates the A-to-Z
 *            (up to 5 pages) to find matching settlement records — kept
 *            hand-rolled because the iterator + external geocoder don't
 *            fit a URL-driven factory.
 *   Collection: GET /directory-record/{id}/{slug} → htmlScrapeAdapter
 *               parses "Recycling Collection Day: …" / "Rubbish Collection
 *               Day: …" patterns and projects the next occurrence.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const BASE = 'https://www.shetland.gov.uk';
const DIR_ID = '12';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; BinBot/1.0)',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-GB,en;q=0.9',
};

export const GSS_CODE = 'S12000027';

function nextWeekday(name: string): string {
  const days: Record<string, number> = {
    sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
    thursday: 4, friday: 5, saturday: 6,
  };
  const target = days[name.toLowerCase()];
  if (target === undefined) return new Date().toISOString().slice(0, 10);
  const now = new Date();
  const diff = (target - now.getDay() + 7) % 7 || 7;
  const next = new Date(now);
  next.setDate(now.getDate() + diff);
  return next.toISOString().slice(0, 10);
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => BASE,
  parseAddresses: () => [],

  collectionUrl: (address) => {
    const slug = address.display.toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/-+/g, '-');
    return `${BASE}/directory-record/${address.uprn}/${slug}`;
  },
  collectionRequestInit: () => ({ headers: HEADERS }),
  parseCollections: (html): BinCollection[] => {
    const collections: BinCollection[] = [];
    const patterns: Array<[RegExp, BinCollection['bin_type'], string]> = [
      [/recycling\s+collection\s+day[^:]*:\s*([A-Za-z]+)/i, 'recycling', 'blue'],
      [/rubbish\s+collection\s+day[^:]*:\s*([A-Za-z]+)/i, 'general', 'grey'],
    ];

    for (const [re, binType, colour] of patterns) {
      const m = re.exec(html);
      if (!m) continue;
      const day = m[1].trim();
      collections.push({
        bin_type: binType,
        date: nextWeekday(day),
        colour,
        frequency: 'unknown',
        notes: `${day} collection — download 2026 calendar from shetland.gov.uk for specific dates`,
      });
    }

    // Fallback: <th>Recycling Collection Day</th><td>Friday</td> table rows.
    if (collections.length === 0) {
      const tableRe =
        /<th[^>]*>\s*(Recycling|Rubbish)\s+Collection\s+Day\s*<\/th>\s*<td[^>]*>\s*([A-Za-z]+)\s*<\/td>/gi;
      let tm: RegExpExecArray | null;
      while ((tm = tableRe.exec(html)) !== null) {
        const [, type, day] = tm;
        const isRecycling = /recycl/i.test(type);
        collections.push({
          bin_type: isRecycling ? 'recycling' : 'general',
          date: nextWeekday(day),
          colour: isRecycling ? 'blue' : 'grey',
          frequency: 'unknown',
          notes: `${day} collection — download 2026 calendar from shetland.gov.uk for specific dates`,
        });
      }
    }

    return collections;
  },

  dedupe: false,
});

async function fetchHtml(url: string): Promise<string | null> {
  const res = await fetch(url, { headers: HEADERS }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.text().catch(() => null);
}

export const shetlandAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const clean = postcode.replace(/\s+/g, '').toUpperCase();

    // Resolve locality via postcodes.io to narrow the A-to-Z search.
    let locality = '';
    const geo = await fetch(`https://api.postcodes.io/postcodes/${clean}`, {
      headers: HEADERS,
    }).catch(() => null);
    if (geo?.ok) {
      const j = (await geo.json().catch(() => null)) as {
        result?: { admin_ward?: string; parish?: string };
      } | null;
      locality = j?.result?.admin_ward ?? j?.result?.parish ?? '';
    }

    const letter = locality ? locality[0].toUpperCase() : 'L'; // default Lerwick.

    const results: BinAddress[] = [];
    const seen = new Set<string>();

    for (let page = 1; page <= 5; page++) {
      const html = await fetchHtml(`${BASE}/directory/${DIR_ID}/a-to-z/${letter}?page=${page}`);
      if (!html) break;

      const re = /\/directory-record\/(\d+)\/([^"'\s]+)/g;
      let m: RegExpExecArray | null;
      let found = false;
      while ((m = re.exec(html)) !== null) {
        const [, id, slug] = m;
        if (seen.has(id)) continue;
        seen.add(id);
        found = true;
        results.push({
          uprn: id,
          display: slug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
          postcode: clean,
        });
      }
      if (!found) break;
    }

    if (locality) {
      const localityLower = locality.toLowerCase();
      const filtered = results.filter(a =>
        a.display.toLowerCase().includes(localityLower) ||
        localityLower.includes(a.display.toLowerCase().split(',')[0]),
      );
      if (filtered.length) return filtered;
    }

    return results.slice(0, 30);
  },
  getCollections: collectionImpl.getCollections,
};
