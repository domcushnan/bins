/**
 * Bournemouth, Christchurch and Poole (BCP) Council bin day adapter.
 * GSS: E06000058
 *
 * The council's "check your bin day" page links to its Power Pages portal
 * (bcpportal.bcpcouncil.gov.uk/checkyourbincollection). The portal's own
 * script does everything from the browser, no sign-in:
 *
 *   1. Address search against the council's gazetteer (Azure API Management):
 *        GET {apim}/statmap/bcp_gazetteer/suggest?token=…&searchedTerm={pc}
 *          → { items: [{ id, address }] }
 *        GET {apim}/statmap/bcp_gazetteer/{id}?token=…
 *          → { UPRN, POSTCODE, GEO_SINGLE_ADDRESS_LABEL, … }
 *   2. Bin days from a Power Automate flow:
 *        POST {flow url} { uprn }
 *          → { data: [{ wasteContainerUsageTypeDescription,
 *                       wasteContainerDescription, scheduleDateRange: [ISO…] }] }
 *
 * The gazetteer token and the signed flow URL are published in the portal
 * page, so we read them from the page on each lookup rather than pinning
 * values the council may rotate.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, dedupeCollections, inferBinType, normalisePostcode } from '../parsing';

const GSS_CODE = 'E06000058';
const PORTAL_URL = 'https://bcpportal.bcpcouncil.gov.uk/checkyourbincollection/';
const TIMEOUT_MS = 20_000;
/** How many gazetteer detail calls run at once. */
const DETAIL_CONCURRENCY = 8;

export interface BcpPortalConfig {
  /** e.g. https://…azure-api.net/statmap/bcp_gazetteer/ (trailing slash) */
  gazetteerBase: string;
  token: string;
  flowUrl: string;
}

export interface BcpSuggestItem {
  id?: string | number;
  address?: string;
}

export interface BcpGazetteerRecord {
  UPRN?: string | number;
  POSTCODE?: string;
  GEO_SINGLE_ADDRESS_LABEL?: string;
  address?: string;
}

export interface BcpContainer {
  wasteContainerUsageTypeDescription?: string | null;
  wasteContainerDescription?: string | null;
  wasteContainerDomesticschedule?: string | null;
  scheduleDateRange?: string[] | null;
}

/** Read the gazetteer endpoint, its token and the bin-day flow URL from the portal page. */
export function parsePortalConfig(html: string): BcpPortalConfig {
  const gazetteer = /["'](https:\/\/[^"']+\/bcp_gazetteer\/)["']/.exec(html);
  const token = /\?token=([A-Za-z0-9]+)["']/.exec(html);
  const flow = /fetch\(\s*["'](https:\/\/[^"']+)["']\s*,\s*\{[\s\S]{0,400}?JSON\.stringify\(\s*\{\s*uprn\s*:/.exec(html);
  if (!gazetteer || !token || !flow) throw new Error('BCP: portal page layout has changed');
  return { gazetteerBase: gazetteer[1], token: token[1], flowUrl: flow[1].replace(/&amp;/g, '&') };
}

function compactPostcode(pc: string): string {
  return pc.replace(/\s+/g, '').toUpperCase();
}

/** Keep suggestions whose address ends in the searched postcode. */
export function filterSuggestions(items: BcpSuggestItem[], postcode: string): BcpSuggestItem[] {
  const want = compactPostcode(postcode);
  return items.filter(i => {
    if (i.id === undefined || i.id === null || !i.address) return false;
    const tail = i.address.split(',').pop() ?? '';
    return compactPostcode(tail) === want;
  });
}

export function recordToAddress(rec: BcpGazetteerRecord, postcode: string): BinAddress | null {
  const uprn = rec.UPRN === undefined || rec.UPRN === null ? '' : String(rec.UPRN).trim();
  if (!/^\d+$/.test(uprn)) return null;
  const label = (rec.GEO_SINGLE_ADDRESS_LABEL || rec.address || '').replace(/\s+/g, ' ').trim();
  return { uprn, display: label, postcode: (rec.POSTCODE ?? '').trim() || postcode };
}

function binTypeFor(text: string): BinCollection['bin_type'] {
  if (/rubbish|refuse/i.test(text)) return 'general';
  return inferBinType(text);
}

function colourFor(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'black';
    case 'recycling': return 'blue';
    case 'garden': return 'green';
    case 'food': return 'brown';
    default: return 'unknown';
  }
}

function frequencyOf(dates: string[]): BinCollection['frequency'] {
  if (dates.length < 2) return 'unknown';
  const days = (Date.parse(dates[1]) - Date.parse(dates[0])) / 86_400_000;
  if (days >= 6 && days <= 8) return 'weekly';
  if (days >= 13 && days <= 16) return 'fortnightly';
  if (days >= 27 && days <= 32) return 'monthly';
  return 'unknown';
}

/** Today's date in London as YYYY-MM-DD. */
function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Containers with a "( x0 )" count are not at the property (e.g. no garden subscription). */
function hasNoContainers(description: string): boolean {
  return /\(\s*x\s*0\s*\)/i.test(description);
}

export function containersToCollections(containers: BcpContainer[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const c of containers) {
    const usage = (c.wasteContainerUsageTypeDescription ?? '').trim();
    const description = (c.wasteContainerDescription ?? '').trim();
    if (hasNoContainers(description)) continue;
    const dates = (c.scheduleDateRange ?? [])
      .map(d => String(d).slice(0, 10))
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    const bin_type = binTypeFor(usage || description);
    const frequency = frequencyOf(dates);
    for (const date of dates) {
      if (date < today) continue;
      out.push({
        bin_type,
        date,
        colour: colourFor(bin_type),
        frequency,
        notes: usage || description || undefined,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function loadPortalConfig(): Promise<BcpPortalConfig> {
  const res = await fetch(PORTAL_URL, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`BCP: portal HTTP ${res.status}`);
  return parsePortalConfig(await res.text());
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`BCP: gazetteer HTTP ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new Error('BCP: unexpected gazetteer response');
  }
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export const bournemouthChristchurchPooleAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const cfg = await loadPortalConfig();
    const qs = new URLSearchParams({ token: cfg.token, searchedTerm: postcode });
    const data = (await getJson(`${cfg.gazetteerBase}suggest?${qs}`)) as { items?: BcpSuggestItem[] } | null;
    if (!data || !Array.isArray(data.items)) throw new Error('BCP: unexpected gazetteer response');
    const matches = filterSuggestions(data.items, postcode);
    const records = await mapLimited(matches, DETAIL_CONCURRENCY, async item => {
      const detailQs = new URLSearchParams({ token: cfg.token });
      return (await getJson(
        `${cfg.gazetteerBase}${encodeURIComponent(String(item.id))}?${detailQs}`,
      )) as BcpGazetteerRecord;
    });
    const out: BinAddress[] = [];
    const seen = new Set<string>();
    for (const rec of records) {
      const addr = rec ? recordToAddress(rec, postcode) : null;
      if (!addr || seen.has(addr.uprn)) continue;
      seen.add(addr.uprn);
      out.push(addr);
    }
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('BCP: invalid UPRN');
    const cfg = await loadPortalConfig();
    const res = await fetch(cfg.flowUrl, {
      method: 'POST',
      headers: { 'User-Agent': BROWSER_UA, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ uprn }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`BCP: bin day service HTTP ${res.status}`);
    const text = await res.text();
    // The portal treats an empty body as "no information for this address".
    if (!text.trim()) return [];
    let parsed: { data?: BcpContainer[] };
    try {
      parsed = JSON.parse(text) as { data?: BcpContainer[] };
    } catch {
      throw new Error('BCP: unexpected bin day response');
    }
    if (!parsed || (parsed.data !== undefined && !Array.isArray(parsed.data))) {
      throw new Error('BCP: unexpected bin day response');
    }
    return containersToCollections(parsed.data ?? []);
  },
};

export { GSS_CODE as BCP_GSS_CODE };
