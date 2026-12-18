/**
 * Chorley Council and South Ribble Borough Council bin day adapters.
 * GSS: E07000118 (Chorley), E07000126 (South Ribble)
 *
 * Both councils share one Jadu XFP forms site, forms.chorleysouthribble.gov.uk,
 * with a "bin collection days" form each (Chorley /xfp/form/71, South Ribble
 * /xfp/form/70). The forms are server-rendered, so a small cookie jar per
 * lookup is enough:
 *
 *   1. GET  /xfp/form/<id>   → hidden __token/page/locale inputs, the postcode
 *                              text input and the "Lookup" callback button
 *   2. POST the form back with the postcode and that callback
 *        → the same page with a <select> of properties; option values are
 *          UPRNs ("111111" is "I cannot find my property")
 *   3. POST the form again with the chosen UPRN and next=Next
 *        → a page with table.data-table: "<service>" | "DD/MM/YY"
 *
 * Step 3 only moves the form to its results page; nothing is submitted, so
 * the lookup is read-only. Each service shows its next date only. Under load
 * the council's round lookup can answer "error" instead of a table; that is
 * thrown as a failure rather than read as "no collections".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  redactUrl,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const CHORLEY_GSS_CODE = 'E07000118';
export const SOUTH_RIBBLE_GSS_CODE = 'E07000126';

const ORIGIN = 'https://forms.chorleysouthribble.gov.uk';
const NOT_LISTED = '111111';

type Stream = { bin_type: BinCollection['bin_type']; colour: string; frequency: BinCollection['frequency'] };

interface CouncilForm {
  name: string;
  formId: number;
  /** Ordered most-specific first; matched against the service name. */
  streams: ReadonlyArray<readonly [RegExp, Stream]>;
}

// Neither form names the caddy colour.
const FOOD: Stream = { bin_type: 'food', colour: 'unknown', frequency: 'weekly' };

// Colours follow the names each form's own page script gives the services.
export const CHORLEY_FORM: CouncilForm = {
  name: 'Chorley',
  formId: 71,
  streams: [
    [/food/i, FOOD],
    [/garden/i, { bin_type: 'garden', colour: 'grey', frequency: 'fortnightly' }],
    [/paper|card/i, { bin_type: 'recycling', colour: 'brown', frequency: 'fortnightly' }],
    [/recycl/i, { bin_type: 'recycling', colour: 'blue', frequency: 'fortnightly' }],
    [/residual|refuse|general/i, { bin_type: 'general', colour: 'green', frequency: 'fortnightly' }],
  ],
};

export const SOUTH_RIBBLE_FORM: CouncilForm = {
  name: 'South Ribble',
  formId: 70,
  streams: [
    [/food/i, FOOD],
    [/garden/i, { bin_type: 'garden', colour: 'brown', frequency: 'fortnightly' }],
    [/recycl/i, { bin_type: 'recycling', colour: 'blue', frequency: 'fortnightly' }],
    [/refuse|residual|general/i, { bin_type: 'general', colour: 'grey', frequency: 'fortnightly' }],
  ],
};

/** Decode an HTML attribute value, including hex entities such as &#x7B;. */
function decodeAttr(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag);
  return m ? decodeAttr(m[1]) : null;
}

/** The form-builder <form> markup, or null when the page doesn't carry it. */
function builderForm(html: string): string | null {
  const start = html.search(/<form[^>]*form--form-builder/);
  if (start < 0) return null;
  const end = html.indexOf('</form>', start);
  return html.slice(start, end < 0 ? undefined : end);
}

export interface XfpState {
  /** Every named input in the form (hidden fields and the postcode field). */
  fields: Record<string, string>;
  postcodeField: string | null;
  callback: string | null;
  selectName: string | null;
  options: Array<{ value: string; text: string }>;
}

/** Read the inputs, lookup callback and property select from an XFP page. */
export function parseXfpForm(html: string): XfpState | null {
  const form = builderForm(html);
  if (!form) return null;
  const fields: Record<string, string> = {};
  let postcodeField: string | null = null;
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const name = attr(tag, 'name');
    if (!name) continue;
    const type = (attr(tag, 'type') ?? 'text').toLowerCase();
    if (type === 'search' || type === 'submit' || type === 'button') continue;
    fields[name] = attr(tag, 'value') ?? '';
    if (type === 'text' && /postal-code/i.test(attr(tag, 'autocomplete') ?? '')) postcodeField = name;
  }
  const cb = /<button\b[^>]*name="callback"[^>]*>/i.exec(form);
  const callback = cb ? attr(cb[0], 'value') : null;

  const sel = /<select\b([^>]*)>([\s\S]*?)<\/select>/i.exec(form);
  const selectName = sel ? attr(sel[0].slice(0, sel[0].indexOf('>') + 1), 'name') : null;
  const options: XfpState['options'] = [];
  if (sel) {
    for (const o of sel[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
      options.push({ value: attr(`<option ${o[1]}>`, 'value') ?? '', text: decodeHtmlText(o[2]) });
    }
  }
  return { fields, postcodeField, callback, selectName, options };
}

/** Property options as addresses; drops the placeholder and "not listed" rows. */
export function xfpAddresses(state: XfpState, postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const { value, text } of state.options) {
    if (!/^\d{4,}$/.test(value) || value === NOT_LISTED || !text || seen.has(value)) continue;
    seen.add(value);
    out.push({ uprn: value, display: text, postcode });
  }
  return out;
}

/** "22/12/26" or "22/12/2026" → ISO. */
function parseShortDate(raw: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const month = Number(m[2]);
  const day = Number(m[1]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

/** Read the results table. Throws if the page has no table at all. */
export function parseXfpSchedule(html: string, council: CouncilForm, now: Date = new Date()): BinCollection[] {
  const table = /<table[^>]*class="[^"]*data-table[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!table) {
    // The council's round lookup sometimes answers "error" in place of the table.
    if (/id="Wasteroundschedule"[^>]*>\s*error\s*</i.test(html)) {
      throw new Error(`${council.name}: the council's schedule service returned an error`);
    }
    throw new Error(`${council.name}: collection page had no schedule table`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c => decodeHtmlText(c[1]));
    if (cells.length < 2) continue;
    const [service, rawDate] = cells;
    let date = parseShortDate(rawDate);
    if (!date || date < today) continue;
    const stream = council.streams.find(([re]) => re.test(service))?.[1];
    // South Ribble's service notice overrides the ordinary round dates.
    // https://southribble.gov.uk/recycling-waste/christmas-waste-collections
    if(council.formId===SOUTH_RIBBLE_FORM.formId){
      if(stream?.bin_type==='garden' && date>'2026-12-18' && date<'2027-01-18') continue;
      if(date==='2026-12-25' || date==='2027-01-01'){
        if(!stream || stream.bin_type==='other') continue;
        const grey = stream.bin_type==='general';
        date = date==='2026-12-25' ? (grey?'2026-12-24':'2026-12-23') : (grey?'2026-12-31':'2026-12-30');
        if(date<today) continue;
      }
    }
    out.push({
      bin_type: stream?.bin_type ?? 'other',
      date,
      colour: stream?.colour ?? 'unknown',
      frequency: stream?.frequency ?? 'unknown',
      notes: service,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** A small cookie-carrying client for one form session. */
class FormSession {
  private cookies = new Map<string, string>();

  constructor(private readonly tag: string) {}

  private remember(res: Response) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  /** Fetch and return the page text; strict requests also check for refusals. */
  async request(url: string, form: Record<string, string> | null, strict: boolean): Promise<string> {
    const res = await safeFetch(url, {
      method: form ? 'POST' : 'GET',
      tag: this.tag,
      headers: this.headers(
        form ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: url } : {},
      ),
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    const body = res ? await res.text() : null;
    if (strict) assertNotBlocked(res, body, this.tag);
    if (!res || !res.ok) {
      throw new Error(`${this.tag}: form request failed (HTTP ${res?.status ?? 'no answer'}) ${redactUrl(url)}`);
    }
    this.remember(res);
    return body ?? '';
  }
}

/** Steps 1 and 2: open the form and search the postcode. */
async function searchPostcode(
  council: CouncilForm,
  session: FormSession,
  postcode: string,
  strict: boolean,
): Promise<XfpState> {
  const url = `${ORIGIN}/xfp/form/${council.formId}`;
  const start = parseXfpForm(await session.request(url, null, strict));
  if (!start || !start.postcodeField || !start.callback) {
    throw new Error(`${council.name}: bin collection form has changed`);
  }
  const results = parseXfpForm(
    await session.request(
      url,
      { ...start.fields, [start.postcodeField]: postcode, callback: start.callback },
      strict,
    ),
  );
  if (!results || !results.selectName) {
    throw new Error(`${council.name}: property list missing from the form`);
  }
  return results;
}

function xfpAdapter(council: CouncilForm): BinAdapter {
  return {
    async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
      const postcode = normalisePostcode(rawPostcode);
      const state = await searchPostcode(council, new FormSession(council.name), postcode, true);
      return xfpAddresses(state, postcode);
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      const postcode = normalisePostcode(address.postcode);
      const session = new FormSession(council.name);
      const state = await searchPostcode(council, session, postcode, false);
      if (!state.options.some(o => o.value === address.uprn)) {
        throw new Error(`${council.name}: property is no longer listed for its postcode`);
      }
      const html = await session.request(
        `${ORIGIN}/xfp/form/${council.formId}`,
        { ...state.fields, [state.selectName!]: address.uprn, next: 'Next' },
        false,
      );
      return parseXfpSchedule(html, council);
    },
  };
}

export const chorleyAdapter: BinAdapter = xfpAdapter(CHORLEY_FORM);
export const southRibbleAdapter: BinAdapter = xfpAdapter(SOUTH_RIBBLE_FORM);
