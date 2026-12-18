/**
 * Hart District Council bin day adapter.
 * GSS: E07000089
 *
 * The "When is my bin day?" page on www.hart.gov.uk uses the council's own
 * Drupal module, which answers Drupal AJAX requests (a JSON array of commands
 * whose "insert" command carries an HTML fragment):
 *
 *   1. GET /bbd-whitespace/list-addresses?postalCode={pc}&_wrapper_format=drupal_ajax
 *        → <select id="whitespace-address"> with
 *          <option class="address-item" value="{uprn}" aria-label="{address}">,
 *          or <p class="error-message">Invalid postcode…</p> when the
 *          postcode has no Hart properties.
 *   2. GET /bbd-whitespace/next-collection-dates?uprn={uprn}&uri=entity:node/172
 *          &text=View the calendar&_wrapper_format=drupal_ajax
 *        → <table id="bin-collection-dates-table"> rows: a "bin-service" cell
 *          whose classes name each service (bin-service-refuse-collection-service,
 *          bin-service-food-waste-collection-service, …) and a
 *          "bin-service-date" cell such as "18 December" (no year).
 *
 * Only www.hart.gov.uk is called. Year-less dates go through parseUkDate,
 * which places them relative to today's London date.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000089';
const BASE = 'https://www.hart.gov.uk/bbd-whitespace';
// The page passes its calendar link along with the UPRN; the module expects it.
const CALENDAR_URI = 'entity:node/172';
const CALENDAR_TEXT = 'View the calendar';
const TAG = 'Hart';

interface AjaxCommand {
  command?: string;
  data?: unknown;
}

function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Join the HTML carried by a Drupal AJAX response's insert commands. */
export function ajaxHtml(body: unknown): string {
  if (!Array.isArray(body)) throw new Error(`${TAG}: unexpected response`);
  return (body as AjaxCommand[])
    .filter(c => c && c.command === 'insert' && typeof c.data === 'string')
    .map(c => c.data as string)
    .join('\n');
}

// ── Parsing ──────────────────────────────────────────────────────────────────

export function parseHartAddresses(html: string, postcode: string): BinAddress[] {
  const select = /<select\b[^>]*id="whitespace-address"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) {
    const error = decode(/<p\b[^>]*class="[^"]*error-message[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1] ?? '');
    // The module answers "Invalid postcode" for any postcode it holds no properties for.
    if (/invalid postcode|no address|not found/i.test(error)) return [];
    throw new Error(`${TAG}: address list missing`);
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const re = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(select[1]))) {
    const attrs = m[1];
    const uprn = /\bvalue="(\d+)"/.exec(attrs)?.[1];
    if (!uprn || seen.has(uprn)) continue;
    const label = /\baria-label="([^"]*)"/.exec(attrs)?.[1];
    const display = decode(label || m[2]);
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

const SERVICE_TYPES: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl/i, 'recycling'],
  [/refuse|rubbish|general|residual/i, 'general'],
];

function typeOfService(service: string): BinCollection['bin_type'] {
  for (const [re, t] of SERVICE_TYPES) if (re.test(service)) return t;
  return inferBinType(service.replace(/-/g, ' '));
}

function serviceLabel(service: string): string {
  const s = service.replace(/-collection-service$/, '').replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function parseHartCollections(html: string, now: Date = new Date()): BinCollection[] {
  const table = /<table\b[^>]*id="bin-collection-dates-table"[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!table) {
    // Seen for some properties: "Service is not available at the moment."
    if (/not available/i.test(decode(html))) throw new Error(`${TAG}: collection service unavailable`);
    throw new Error(`${TAG}: collection table missing`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const rows = table[1].match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];
  for (const row of rows) {
    const cls = /<td\b[^>]*class="([^"]*\bbin-service\b[^"]*)"/i.exec(row)?.[1] ?? '';
    const dateText = decode(/<td\b[^>]*class="[^"]*bin-service-date[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(row)?.[1] ?? '');
    const date = parseUkDate(dateText, now);
    if (!date || date < today) continue;
    const services = cls
      .split(/\s+/)
      .filter(c => c.startsWith('bin-service-') && c !== 'bin-service-day' && c !== 'bin-service-date')
      .map(c => c.slice('bin-service-'.length));
    for (const service of services) {
      out.push({
        bin_type: typeOfService(service),
        date,
        colour: 'unknown',
        frequency: 'unknown',
        notes: serviceLabel(service),
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

async function getAjax(path: string, params: Record<string, string>): Promise<string> {
  const url = `${BASE}/${path}?${new URLSearchParams({ ...params, _wrapper_format: 'drupal_ajax' })}`;
  const res = await safeFetch(url, {
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    tag: TAG,
  });
  const text = res ? await res.text() : null;
  assertNotBlocked(res, text, TAG);
  if (!res!.ok) throw new Error(`${TAG}: HTTP ${res!.status} from ${redactUrl(url)}`);
  let body: unknown;
  try {
    body = JSON.parse(text ?? '');
  } catch {
    throw new Error(`${TAG}: non-JSON response from ${redactUrl(url)}`);
  }
  return ajaxHtml(body);
}

export const hartAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const html = await getAjax('list-addresses', { postalCode: postcode });
    return parseHartAddresses(html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const html = await getAjax('next-collection-dates', {
      uprn,
      uri: CALENDAR_URI,
      text: CALENDAR_TEXT,
    });
    return parseHartCollections(html);
  },
};

export { GSS_CODE as HART_GSS_CODE };
