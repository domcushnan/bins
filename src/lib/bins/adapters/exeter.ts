/**
 * Exeter City Council bin day adapter.
 * GSS: E07000041
 *
 * The council's "When is my bin collected?" page drives a jQuery autocomplete
 * backed by a JSON endpoint on exeter.gov.uk:
 *
 *   GET /repositories/hidden-pages/address-finder/?qtype=bins&term={postcode}
 *     → [{ label: "full address", UPRN: "...", Results: "<h2>...</h2>..." }]
 *   GET /repositories/hidden-pages/address-finder/?qsource=UPRN&qtype=bins&term={uprn}
 *     → the same shape for one property
 *
 * `Results` is an HTML fragment with one <h2> per service ("Refuse
 * collection") followed by "Your next ... collection will be on" and an <h3>
 * holding a bin icon (alt "Black bin") and the date ("Thursday, 31st December
 * 2026"). Services the property doesn't have (e.g. unsubscribed garden waste)
 * have no date and are skipped. Only the next date per service is published.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, parseUkDate, safeFetch } from '../parsing';

const GSS_CODE = 'E07000041';
const FINDER_URL = 'https://exeter.gov.uk/repositories/hidden-pages/address-finder/';
const TAG = 'exeter';

export interface ExeterFinderRow {
  label?: string;
  UPRN?: string | number;
  Results?: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

const compact = (s: string) => s.replace(/\s+/g, '').toUpperCase();

/** "1 Example Road,  Exeter,  ZZ1 1ZZ" → "1 Example Road, Exeter, ZZ1 1ZZ" */
function tidyLabel(label: string): string {
  return label.split(',').map(s => s.trim()).filter(Boolean).join(', ');
}

/**
 * Turn finder rows into addresses. The finder also matches partial text, so
 * rows whose label ends in a different postcode are dropped.
 */
export function rowsToAddresses(rows: ExeterFinderRow[], postcode: string): BinAddress[] {
  const want = compact(postcode);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = r.UPRN === undefined || r.UPRN === null ? '' : String(r.UPRN).trim();
    const label = tidyLabel(r.label ?? '');
    if (!/^\d+$/.test(uprn) || !label || seen.has(uprn)) continue;
    const pc = /([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\s*$/i.exec(label)?.[1];
    if (pc && compact(pc) !== want) continue;
    seen.add(uprn);
    out.push({ uprn, display: label, postcode });
  }
  return out;
}

function binTypeFor(title: string): BinCollection['bin_type'] {
  if (/food/i.test(title)) return 'food';
  if (/garden/i.test(title)) return 'garden';
  if (/glass/i.test(title)) return 'glass';
  if (/recycl/i.test(title)) return 'recycling';
  if (/refuse|rubbish|general|residual/i.test(title)) return 'general';
  return 'other';
}

function colourFrom(alt: string): string {
  const m = /\b(black|blue|green|brown|grey|gray|purple|red|orange|white|yellow)\b/i.exec(alt);
  if (!m) return 'unknown';
  const c = m[1].toLowerCase();
  return c === 'gray' ? 'grey' : c;
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Upcoming collections from a row's `Results` HTML fragment. */
export function parseResults(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const section of html.split(/<h2[^>]*>/i).slice(1)) {
    const end = section.search(/<\/h2>/i);
    if (end < 0) continue;
    const title = htmlToText(section.slice(0, end));
    const h3 = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(section);
    if (!h3) continue;
    const text = htmlToText(h3[1]);
    const dateText = /\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4}/.exec(text)?.[0];
    const date = dateText ? parseUkDate(dateText, now) : null;
    if (!date || date < today) continue;
    const alt = /alt=['"]([^'"]*)['"]/i.exec(h3[1])?.[1] ?? '';
    out.push({
      bin_type: binTypeFor(title),
      date,
      colour: colourFrom(alt),
      frequency: 'unknown',
      notes: title,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function finder(params: Record<string, string>, what: string): Promise<ExeterFinderRow[]> {
  const url = `${FINDER_URL}?${new URLSearchParams(params)}`;
  const res = await safeFetch(url, { tag: TAG, headers: { Accept: 'application/json' } });
  if (!res) throw new Error(`Exeter ${what}: network error`);
  if (!res.ok) throw new Error(`Exeter ${what}: HTTP ${res.status}`);
  const text = (await res.text()).trim();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Exeter ${what}: unexpected response`);
  }
  if (!Array.isArray(data)) throw new Error(`Exeter ${what}: unexpected response`);
  return data as ExeterFinderRow[];
}

export const exeterAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const rows = await finder({ qtype: 'bins', term: postcode }, 'address lookup');
    return rowsToAddresses(rows, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Exeter: invalid UPRN');
    const rows = await finder({ qsource: 'UPRN', qtype: 'bins', term: uprn }, 'schedule');
    const row = rows.find(r => String(r.UPRN ?? '').trim() === uprn);
    if (!row) return [];
    if (typeof row.Results !== 'string') throw new Error('Exeter schedule: unexpected response');
    return parseResults(row.Results).map(c=>({...c,dateSource:'council' as const}));
  },
};

export { GSS_CODE as EXETER_GSS_CODE };
