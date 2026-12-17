/**
 * London Borough of Southwark bin day adapter.
 * GSS: E09000028
 *
 * The council's bin lookup (services.southwark.gov.uk/bins/lookup) is a plain
 * form with an address finder:
 *
 *   1. GET /llpg/lookup?postcode={pc}&classification=R&callback={fn}
 *        → JSONP: fn([{ Uprn, AddressLine1, ..., PostalCode }])
 *      The council's own form asks for classification "R" (residential).
 *   2. GET /bins/lookup/{uprn}
 *        → HTML with one `binProduct` block per service: a title
 *          ("Refuse Collection"), a schedule line ("Every Tuesday fortnightly"),
 *          "Last collection: ..." and "Next collection: Tue, 22 December 2026".
 *
 * Some properties get the page's own error message ("An error has occurred
 * whilst trying to get the collection schedules") instead of blocks. That is
 * a failure on the council's side, so we throw rather than report an empty
 * schedule.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, parseUkDate, safeFetch } from '../parsing';

const GSS_CODE = 'E09000028';
const BASE = 'https://services.southwark.gov.uk';
const LLPG_URL = `${BASE}/llpg/lookup`;
const BINS_URL = `${BASE}/bins/lookup`;
const JSONP_CALLBACK = 'binsLookup';
const TAG = 'southwark';

export interface SouthwarkLlpgRow {
  Uprn?: string | number;
  AddressLine1?: string;
  AddressLine2?: string;
  PostalCode?: string;
}

/** Postcode as the council's form formats it: upper case, one space before the inward code. */
function formatPostcode(raw: string): string {
  const compact = normalisePostcode(raw).replace(/\s/g, '');
  if (compact.length >= 5 && compact.length <= 7) {
    return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
  }
  return normalisePostcode(raw);
}

/** Unwrap `callback([...])` (or bare JSON) into rows. */
export function parseJsonp(text: string): SouthwarkLlpgRow[] {
  const body = text.trim();
  const open = body.indexOf('(');
  const close = body.lastIndexOf(')');
  const json = body.startsWith('[') || body.startsWith('null')
    ? body
    : open >= 0 && close > open ? body.slice(open + 1, close) : '';
  if (!json) throw new Error('Southwark: unexpected address response');
  const data: unknown = JSON.parse(json);
  if (data === null) return [];
  if (!Array.isArray(data)) throw new Error('Southwark: unexpected address response');
  return data as SouthwarkLlpgRow[];
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
}

export function rowsToAddresses(rows: SouthwarkLlpgRow[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = r.Uprn === undefined || r.Uprn === null ? '' : String(r.Uprn).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    const line = [r.AddressLine1, r.AddressLine2]
      .map(s => (s ?? '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(', ');
    out.push({
      uprn,
      display: titleCase(line),
      postcode: r.PostalCode?.trim() || postcode,
    });
  }
  return out;
}

function htmlToText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function binTypeFor(title: string): BinCollection['bin_type'] {
  if (/food/i.test(title)) return 'food';
  if (/garden/i.test(title)) return 'garden';
  if (/recycl/i.test(title)) return 'recycling';
  if (/glass/i.test(title)) return 'glass';
  if (/refuse|rubbish|general|residual|domestic\s+waste/i.test(title)) return 'general';
  return 'other';
}

function colourFrom(alt: string): string {
  const m = /\b(black|blue|green|brown|grey|gray|purple|red|orange|white|clear)\b/i.exec(alt);
  if (!m) return 'unknown';
  const c = m[1].toLowerCase();
  return c === 'gray' ? 'grey' : c;
}

function frequencyFrom(schedule: string): BinCollection['frequency'] {
  if (/fortnight|every\s+other|alternate/i.test(schedule)) return 'fortnightly';
  if (/month/i.test(schedule)) return 'monthly';
  if (/every\s+\w+day\b|weekly|every\s+week/i.test(schedule)) return 'weekly';
  return 'unknown';
}

export function hasCouncilError(html: string): boolean {
  return /class="[^"]*\berrorMessage\b[^"]*"[^>]*>\s*An error has occurred/i.test(html);
}

/** Today's date in London as YYYY-MM-DD. */
function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** One collection per `binProduct` block: its next date, title, schedule and bin picture. */
export function parseSchedule(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const blocks = html.split(/<div[^>]+class="[^"]*\bbinProduct\b[^"]*"/i).slice(1);
  const out: BinCollection[] = [];

  for (const block of blocks) {
    const titleHtml =
      /id="[^"]*CollectionTitle"[^>]*>([\s\S]*?)<\/p>/i.exec(block)?.[1] ??
      /<p[^>]*class="[^"]*\bh3\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(block)?.[1] ??
      '';
    const title = htmlToText(titleHtml);
    const text = htmlToText(block);
    const next = /Next collection:\s*(?:[A-Za-z]+,?\s+)?(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i.exec(text);
    if (!next) continue;
    const date = parseUkDate(next[1]);
    if (!date || date < today) continue;

    const schedule = /<p[^>]*class="[^"]*\bh4\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(block)?.[1] ?? '';
    const alt = /<img[^>]*\balt="([^"]*)"/i.exec(block)?.[1] ?? '';
    const bin_type = binTypeFor(title || text);
    out.push({
      bin_type,
      date,
      colour: colourFrom(alt),
      frequency: frequencyFrom(htmlToText(schedule)),
      notes: title || undefined,
    });
  }

  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function getText(url: string, accept: string): Promise<string> {
  const res = await safeFetch(url, { tag: TAG, headers: { Accept: accept, Referer: BINS_URL } });
  if (!res) throw new Error('Southwark: request failed');
  if (!res.ok) throw new Error(`Southwark: HTTP ${res.status}`);
  return res.text();
}

export const southwarkAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = formatPostcode(rawPostcode);
    const qs = new URLSearchParams({ postcode, classification: 'R', callback: JSONP_CALLBACK });
    const text = await getText(`${LLPG_URL}?${qs}`, 'application/javascript, */*');
    return rowsToAddresses(parseJsonp(text), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Southwark: invalid UPRN');
    const html = await getText(`${BINS_URL}/${uprn}`, 'text/html,application/xhtml+xml,*/*');
    if (hasCouncilError(html)) throw new Error('Southwark: council could not load the collection schedule');
    return parseSchedule(html);
  },
};

export { GSS_CODE as SOUTHWARK_GSS_CODE };
