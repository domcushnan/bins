/**
 * Slough Borough Council bin day adapter.
 * GSS: E06000039
 *
 * Slough's collection schedules live as Drupal directory records keyed by
 * street, not by UPRN. There is no postcode → street API on the council
 * site, so address lookup needs an external geocoder (Google Maps) to
 * resolve postcode → route name, then the directory search.
 *
 * Hybrid: hand-rolled lookupAddresses (Google Maps + directory search,
 * env-key gated); htmlScrapeAdapter for the per-record collection page
 * which is just a GET.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000039';
const BASE_URL = 'https://www.slough.gov.uk';
const DIRECTORY_SEARCH = `${BASE_URL}/directory/search`;
const MAPS_GEOCODE = 'https://maps.googleapis.com/maps/api/geocode/json';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food\s+waste\s+caddy|red\s+bin/i, 'food'],
  [/food/i,                            'food'],
  [/garden/i,                          'garden'],
  [/glass/i,                           'glass'],
  [/green\s+bin|recycl/i,              'recycling'],
  [/grey\s+bin|general|rubbish/i,      'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/red\s+bin|food/i,             'red'],
  [/green\s+bin|recycl|garden/i,  'green'],
  [/grey\s+bin|general/i,         'grey'],
];

function inferBinType(l: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(l)) return type;
  return 'other';
}
function inferColour(l: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(l)) return c;
  return 'unknown';
}

const DAY_NAMES: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

function scheduleToUpcomingDates(
  scheduleText: string,
  frequency: BinCollection['frequency'],
): string[] {
  const lower = scheduleText.toLowerCase();
  let dayOfWeek = -1;
  for (const [name, num] of Object.entries(DAY_NAMES)) {
    if (lower.includes(name)) { dayOfWeek = num; break; }
  }
  if (dayOfWeek === -1) return [];

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const daysUntil = (dayOfWeek - today.getDay() + 7) % 7;
  const firstDate = new Date(today);
  firstDate.setDate(today.getDate() + (daysUntil === 0 ? 0 : daysUntil));

  const step = frequency === 'fortnightly' ? 14 : 7;
  const dates: string[] = [];
  const d = new Date(firstDate);
  for (let i = 0; i < 8; i++) {
    dates.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() + step);
  }
  return dates;
}

function parseDefinitionList(html: string): Array<{ heading: string; content: string }> {
  const pairs: Array<{ heading: string; content: string }> = [];
  const dtddRe = /<dt[^>]*>([\s\S]*?)<\/dt>[\s\S]*?<dd[^>]*>([\s\S]*?)<\/dd>/gi;
  let m: RegExpExecArray | null;
  while ((m = dtddRe.exec(html)) !== null) {
    const heading = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const content = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    pairs.push({ heading, content });
  }
  return pairs;
}

async function getStreetFromPostcode(postcode: string): Promise<string | null> {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!key) return null;

  const url =
    `${MAPS_GEOCODE}?address=${encodeURIComponent(postcode)},+Slough,+UK` +
    `&components=country:GB&key=${key}`;

  const res = await fetch(url).catch(() => null);
  if (!res || !res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    status: string;
    results: Array<{
      address_components: Array<{ long_name: string; types: string[] }>;
    }>;
  } | null;
  if (!data || data.status !== 'OK' || !data.results.length) return null;

  for (const result of data.results) {
    const route = result.address_components.find(c => c.types.includes('route'));
    if (route) return route.long_name;
  }
  return null;
}

async function searchDirectory(
  streetName: string,
): Promise<Array<{ path: string; display: string }>> {
  const url =
    `${DIRECTORY_SEARCH}?directoryID=30&showInMap=&keywords=${encodeURIComponent(streetName)}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } }).catch(() => null);
  if (!res || !res.ok) return [];
  const html = await res.text().catch(() => '');

  const out: Array<{ path: string; display: string }> = [];
  const linkRe = /href="(\/directory-record\/[^"]+)"[^>]*><span[^>]*>([^<]+)<\/span>/g;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    out.push({ path: m[1], display: m[2].trim() });
  }
  return out;
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (address) => `${BASE_URL}${address.uprn}`,
  collectionRequestInit: () => ({ headers: { 'User-Agent': UA } }),
  parseCollections: (html): BinCollection[] => {
    const pairs = parseDefinitionList(html);
    const out: BinCollection[] = [];

    for (const { heading, content } of pairs) {
      if (
        /^address$/i.test(heading) ||
        /all addresses/i.test(heading) ||
        !content
      ) continue;
      if (/no (?:garden|waste) collections/i.test(content)) continue;

      let frequency: BinCollection['frequency'] = 'unknown';
      if (/every other|alternate|fortnightly/i.test(content)) frequency = 'fortnightly';
      else if (/every week|weekly/i.test(content)) frequency = 'weekly';
      else if (/every (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i.test(content.toLowerCase())) frequency = 'weekly';

      const bin_type = inferBinType(heading);
      const colour = inferColour(heading);

      for (const date of scheduleToUpcomingDates(content, frequency)) {
        out.push({
          bin_type, date, colour, frequency,
          notes: content.slice(0, 200) || undefined,
        });
      }
    }
    return dedupeCollections(out);
  },

  dedupe: false,
});

export const sloughAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase();
    const street = await getStreetFromPostcode(pc);
    if (!street) return [];

    const results = await searchDirectory(street);
    if (!results.length) return [];

    return results.map(r => ({
      uprn: r.path,
      display: r.display,
      postcode: pc,
    }));
  },
  getCollections: collectionImpl.getCollections,
};

export { GSS_CODE as SLOUGH_GSS_CODE };
