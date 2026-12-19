/**
 * Adur District Council and Worthing Borough Council bin day adapters.
 * GSS: E07000223 (Adur), E07000229 (Worthing)
 *
 * The two councils run one shared waste service and one bin-day page
 * (www.adur-worthing.gov.uk/bin-day/), which is a pair of plain GET forms:
 *
 *   1. GET /bin-day/?brlu-address-postcode={pc}&return-url=/bin-day/
 *        → HTML with a `brlu-selected-address` <select>; each option's value
 *          is the property's UPRN and its text is the full address.
 *          An unknown postcode gets "Sorry no results for the supplied postcode".
 *   2. GET /bin-day/?brlu-selected-address={uprn}&return-url=/bin-day/
 *        → HTML with one `bin-collection-listing-row` per service: an <h2>
 *          title ("General rubbish"), a lid colour line ("Grey bin lid"),
 *          "Frequency: Fortnightly collections" and "Next collection dates:"
 *          followed by <br>-separated, year-less dates ("Wednesday 30th December").
 *
 * The same code serves both councils; only the exported name and GSS differ.
 */

import type { Container } from '../containers';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, parseUkDate, safeFetch } from '../parsing';

export const ADUR_GSS_CODE = 'E07000223';
export const WORTHING_GSS_CODE = 'E07000229';

const BIN_DAY_URL = 'https://www.adur-worthing.gov.uk/bin-day/';
const TAG = 'adur-worthing';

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

/** "1 EXAMPLE ROAD WORTHING ZZ1 1ZZ" → "1 Example Road Worthing ZZ1 1ZZ" */
function tidyAddress(raw: string): string {
  const pc = /\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})$/i.exec(raw);
  const body = pc ? raw.slice(0, pc.index).trim() : raw;
  const titled = body.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
  return pc ? `${titled} ${pc[1].toUpperCase()}` : titled;
}

/**
 * Parse the address <select> from a postcode search page.
 * Returns [] for the page's own "no results" message; throws on anything else
 * that lacks the select, so an outage isn't mistaken for an empty postcode.
 */
export function parseAddressPage(html: string, postcode: string): BinAddress[] {
  const select = /<select[^>]*name="brlu-selected-address"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) {
    if (/no results for the supplied postcode/i.test(html)) return [];
    throw new Error('Adur & Worthing: unexpected address page');
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const m of select[1].matchAll(/<option[^>]*value="(\d+)"[^>]*>([^<]*)/gi)) {
    const uprn = m[1];
    if (seen.has(uprn)) continue;
    seen.add(uprn);
    const display = tidyAddress(decodeEntities(m[2]).replace(/\s+/g, ' ').trim());
    if (display) out.push({ uprn, display, postcode });
  }
  return out;
}

function binTypeFor(title: string): BinCollection['bin_type'] {
  if (/food/i.test(title)) return 'food';
  if (/garden/i.test(title)) return 'garden';
  if (/glass/i.test(title)) return 'glass';
  if (/recycl/i.test(title)) return 'recycling';
  if (/rubbish|refuse|general|residual/i.test(title)) return 'general';
  return 'other';
}

// The property page identifies the lid, not the colour of the body.
function lidFor(text: string, contents: string): Container | undefined {
  const m = /^(black|blue|green|brown|grey|gray|purple|red|orange|white|yellow) (bin|caddy) lid$/i.exec(text);
  if (!m) return;
  const lid = m[1].toLowerCase().replace('gray','grey') as NonNullable<Container['lid']>;
  return {kind:m[2].toLowerCase()==='bin'?'bin':'caddy',colour:null,lid,contents};
}

function frequencyFrom(text: string): BinCollection['frequency'] {
  if (/fortnight/i.test(text)) return 'fortnightly';
  if (/weekly/i.test(text)) return 'weekly';
  if (/month/i.test(text)) return 'monthly';
  return 'unknown';
}

/** Today's date in London as YYYY-MM-DD. */
function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Parse the per-service rows of a schedule page into upcoming collections. */
export function parseSchedulePage(html: string, now: Date = new Date()): BinCollection[] {
  if (!/bin-collection-listing-row/.test(html)) {
    throw new Error('Adur & Worthing: unexpected schedule page');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const rows = html.split(/<div[^>]*class="[^"]*bin-collection-listing-row/i).slice(1);
  for (const row of rows) {
    const titleMatch = /<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(row);
    if (!titleMatch) continue;
    const title = htmlToText(titleMatch[1]);
    const bin_type = binTypeFor(title);

    const paragraphs = [...row.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map(m => m[1]);
    const lid = paragraphs.find(p => /\blid\b/i.test(htmlToText(p)));
    const freq = paragraphs.find(p => /Frequency:/i.test(p));
    const next = paragraphs.find(p => /Next collections?(?:\s+dates?)?:/i.test(p));
    if (!next) continue;

    const item = lid ? lidFor(htmlToText(lid),title) : undefined;
    const frequency = freq ? frequencyFrom(htmlToText(freq)) : 'unknown';
    const afterLabel = next.replace(/^[\s\S]*?Next collections?(?:\s+dates?)?:\s*(?:<\/strong>)?/i, '');
    for (const piece of afterLabel.split(/<br\s*\/?>/i)) {
      const text = htmlToText(piece);
      if (!text) continue;
      const date = parseUkDate(text, now);
      if (!date || date < today) continue;
      out.push({ bin_type, date, colour:item?.lid??'unknown', frequency, notes:title,
        dateSource:'council', ...(item?{standardContainers:[item]}:{}) });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function getPage(params: Record<string, string>, what: string): Promise<string> {
  const url = `${BIN_DAY_URL}?${new URLSearchParams({ ...params, 'return-url': '/bin-day/' })}`;
  const res = await safeFetch(url, { tag: TAG });
  if (!res) throw new Error(`Adur & Worthing ${what}: network error`);
  if (!res.ok) throw new Error(`Adur & Worthing ${what}: HTTP ${res.status}`);
  return res.text();
}

const sharedAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const html = await getPage({ 'brlu-address-postcode': postcode }, 'address lookup');
    return parseAddressPage(html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Adur & Worthing: invalid UPRN');
    const html = await getPage({ 'brlu-selected-address': uprn }, 'schedule');
    return parseSchedulePage(html);
  },
};

export const adurAdapter: BinAdapter = sharedAdapter;
export const worthingAdapter: BinAdapter = sharedAdapter;
