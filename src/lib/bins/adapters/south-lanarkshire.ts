/**
 * South Lanarkshire Council bin day adapter.
 * GSS: S12000029
 *
 * Four Jadu CMS street directories (one per area: Cambuslang 161,
 * Clydesdale 160, East Kilbride 162, Hamilton 163). Schedules show as
 * weekly day-of-week tables on each directory record.
 *
 *   Address: postcodes.io → admin_ward narrows which directory(ies) to
 *            scan, then iterates the A-to-Z. Hand-rolled (iterator +
 *            external geocoder).
 *   Collection: GET /directory_record/{id}/{slug} → htmlScrapeAdapter
 *               parses the schedule table or falls back to free-text day.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const BASE = 'https://www.southlanarkshire.gov.uk';

const DIR_IDS: Record<string, number> = {
  cambuslang: 161,
  clydesdale: 160,
  'east kilbride': 162,
  hamilton: 163,
};

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; BinBot/1.0)',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-GB,en;q=0.9',
};

export const GSS_CODE = 'S12000029';

function inferBinType(label: string): BinCollection['bin_type'] {
  const t = label.toLowerCase();
  if (t.includes('food') || t.includes('garden') || t.includes('burgundy')) return 'garden';
  if (t.includes('glass')) return 'glass';
  if (t.includes('clinical')) return 'clinical';
  if (t.includes('recycl') || t.includes('blue') || t.includes('paper') || t.includes('card')) return 'recycling';
  if (t.includes('light grey')) return 'glass';
  if (t.includes('grey')) return 'glass';
  if (t.includes('general') || t.includes('black') || t.includes('non-recycl') || t.includes('residual')) return 'general';
  return 'other';
}

function inferColour(label: string): string {
  const t = label.toLowerCase();
  if (t.includes('burgundy')) return 'burgundy';
  if (t.includes('blue')) return 'blue';
  if (t.includes('light grey')) return 'light-grey';
  if (t.includes('grey') || t.includes('gray')) return 'grey';
  if (t.includes('black')) return 'black';
  if (t.includes('green')) return 'green';
  return 'unknown';
}

function parseFrequency(text: string): BinCollection['frequency'] {
  const t = text.toLowerCase();
  if (t.includes('fortnightly') || t.includes('every 2') || t.includes('alternate')) return 'fortnightly';
  if (t.includes('4 week') || t.includes('four week') || t.includes('monthly')) return 'monthly';
  if (t.includes('weekly') || t.includes('every week')) return 'weekly';
  return 'unknown';
}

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

async function fetchHtml(url: string): Promise<string | null> {
  const res = await fetch(url, { headers: HEADERS }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.text().catch(() => null);
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => BASE,
  parseAddresses: () => [],

  collectionUrl: (address) => {
    const slug = address.display.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return `${BASE}/directory_record/${address.uprn}/${slug}`;
  },
  collectionRequestInit: () => ({ headers: HEADERS }),
  parseCollections: (html): BinCollection[] => {
    const collections: BinCollection[] = [];

    const rowRe =
      /<tr[^>]*>\s*<td[^>]*>\s*([^<]+?)\s*<\/td>\s*<td[^>]*>\s*([A-Za-z]+)\s*<\/td>\s*<td[^>]*>\s*([^<]+?)\s*<\/td>/gi;
    let m: RegExpExecArray | null;
    while ((m = rowRe.exec(html)) !== null) {
      const [, binLabel, dayStr, freqStr] = m;
      const day = dayStr.trim();
      if (!['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].includes(day)) continue;
      collections.push({
        bin_type: inferBinType(binLabel),
        date: nextWeekday(day),
        colour: inferColour(binLabel),
        frequency: parseFrequency(freqStr),
        notes: `${day} collection`,
      });
    }

    if (collections.length === 0) {
      const dayMatch = html.match(
        /collection\s+day[^<]*?(?::\s*|<\/[^>]+>\s*<[^>]+>)\s*([A-Za-z]+day)/i,
      );
      if (dayMatch) {
        const day = dayMatch[1];
        for (const [label, colour, binType] of [
          ['General waste', 'grey', 'general'],
          ['Recycling', 'blue', 'recycling'],
          ['Food/Garden', 'burgundy', 'garden'],
        ] as const) {
          collections.push({
            bin_type: binType,
            date: nextWeekday(day),
            colour,
            frequency: 'fortnightly',
            notes: `${label} — ${day} collection (day only, check calendar for specific dates)`,
          });
        }
      }
    }

    return collections;
  },

  dedupe: false,
});

export const southLanarkshireAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const clean = postcode.replace(/\s+/g, '').toUpperCase();

    let ward = '';
    const geo = await fetch(`https://api.postcodes.io/postcodes/${clean}`, {
      headers: HEADERS,
    }).catch(() => null);
    if (geo?.ok) {
      const j = (await geo.json().catch(() => null)) as {
        result?: { admin_ward?: string };
      } | null;
      ward = (j?.result?.admin_ward ?? '').toLowerCase();
    }

    const dirIds = Object.entries(DIR_IDS)
      .filter(([area]) => !ward || ward.includes(area) || area.includes(ward.split(' ')[0]))
      .map(([, id]) => id);
    const searchDirIds = dirIds.length ? dirIds : Object.values(DIR_IDS);

    const results: BinAddress[] = [];
    const seen = new Set<string>();
    const letter = ward ? ward[0].toUpperCase() : 'A';

    for (const dirId of searchDirIds) {
      for (let page = 1; page <= 5; page++) {
        const html = await fetchHtml(`${BASE}/directory/${dirId}/a_to_z/${letter}?page=${page}`);
        if (!html) break;

        const re = /\/directory_record\/(\d+)\/([^"'\s]+)/g;
        let m: RegExpExecArray | null;
        let found = false;
        while ((m = re.exec(html)) !== null) {
          const [, id, slug] = m;
          if (seen.has(id)) continue;
          seen.add(id);
          found = true;
          results.push({
            uprn: id,
            display: slug.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
            postcode: clean,
          });
        }
        if (!found) break;
      }
    }

    if (ward) {
      const wardWords = ward.split(/\s+/).filter(w => w.length > 3);
      const filtered = results.filter(a =>
        wardWords.some(w => a.display.toLowerCase().includes(w)),
      );
      if (filtered.length >= 3) return filtered.slice(0, 50);
    }

    return results.slice(0, 50);
  },
  getCollections: collectionImpl.getCollections,
};
