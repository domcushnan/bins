/**
 * Ceredigion County Council bin day adapter.
 * GSS: W06000008
 *
 * Ebase Xi session-based multi-step web form
 * (forms.ceredigion.gov.uk/ebase/ufsmain?formid=REFUSE_ROUTES).
 *
 * The form works without JavaScript, so it is driven with plain HTTP form
 * posts rather than a headless browser (which needs a Linux Chromium and so
 * returned nothing anywhere else):
 *
 *   1. GET ufsmain?formid=REFUSE_ROUTES → redirect to REFUSE_ROUTES.eb, sets
 *      JSESSIONID; page holds the "RW" form with hidden Ebase state.
 *   2. POST the form with the Postcode input and the "Find Address" submit
 *      → page with a "Select Address" <select>. Option values are 0-based row
 *      indices (not UPRNs), so the address text is used as the identifier.
 *   3. POST the form with the chosen option plus the select's change-action
 *      hidden field (data-ebv-changeaction → its data-ebv-value) → a "Next"
 *      button appears.
 *   4. POST the form with "Next" → REFUSE_DATES page: one "mb-3" panel per
 *      schedule ("Weekly, every Monday" / "Every 3 weeks") with a
 *      "Next collection: Monday 21st December" line, followed by
 *      "waste_image" blocks naming each bin.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { inferFrequency, normalisePostcode, parseUkDate } from '../parsing';

const GSS_CODE = 'W06000008';
const BASE_URL = 'https://forms.ceredigion.gov.uk/ebase/';
const FORM_URL = `${BASE_URL}ufsmain?formid=REFUSE_ROUTES`;
const USER_AGENT = 'Mozilla/5.0 (compatible; BinDayBot/1.0)';
const TIMEOUT_MS = 20_000;
const TAG = 'Ceredigion';

// ── HTTP session (cookie jar + manual redirects) ─────────────────────────────

interface Page { url: string; html: string }

class EbaseSession {
  private cookies = new Map<string, string>();

  private absorb(res: Response): void {
    const list = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : (res.headers.get('set-cookie') ?? '').split(/,(?=\s*[A-Za-z0-9_$-]+=)/);
    for (const c of list) {
      const kv = c.split(';')[0];
      const i = kv.indexOf('=');
      if (i > 0) this.cookies.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
    }
  }

  private cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async request(url: string, init: { method?: string; body?: URLSearchParams; referer?: string } = {}): Promise<Page | null> {
    let current = url;
    let method = init.method ?? 'GET';
    let body: URLSearchParams | undefined = init.body;
    for (let hop = 0; hop < 6; hop++) {
      const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: 'text/html' };
      const cookie = this.cookieHeader();
      if (cookie) headers.Cookie = cookie;
      if (init.referer) headers.Referer = init.referer;
      if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetch(current, { method, body: body?.toString(), headers, redirect: 'manual', signal: ctrl.signal });
      } catch (err) {
        console.error(`[${TAG}] fetch error:`, String(err));
        return null;
      } finally {
        clearTimeout(timer);
      }
      this.absorb(res);

      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        current = new URL(location, current).toString();
        method = 'GET';
        body = undefined;
        continue;
      }
      if (!res.ok) return null;
      return { url: current, html: await res.text() };
    }
    return null;
  }
}

// ── Ebase form helpers ───────────────────────────────────────────────────────

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=\\s*"([^"]*)"`, 'i'));
  return m ? decodeEntities(m[1]) : null;
}

function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

interface EbaseSelect {
  name: string;
  changeAction: string | null;
  options: Array<{ value: string; text: string }>;
}

interface EbaseForm {
  action: string;
  /** Successful controls (hidden/text inputs, checked boxes, selected options). */
  fields: Array<[string, string]>;
  /** Submit buttons by visible value. */
  buttons: Array<{ name: string; value: string }>;
  /** Selects keyed by their data-ebv-desc. */
  selects: Map<string, EbaseSelect>;
  /** Text inputs keyed by data-ebv-desc → input name. */
  inputsByDesc: Map<string, string>;
  /** Hidden "data-ebv-value" trigger values keyed by input name. */
  triggers: Map<string, string>;
}

export function parseEbaseForm(html: string): EbaseForm | null {
  const formMatch = html.match(/<form\b[^>]*>([\s\S]*?)<\/form>/i);
  if (!formMatch) return null;
  const formTag = formMatch[0].match(/<form\b[^>]*>/i)![0];
  const action = attr(formTag, 'action');
  if (!action) return null;
  const inner = formMatch[1];

  const fields: Array<[string, string]> = [];
  const buttons: Array<{ name: string; value: string }> = [];
  const inputsByDesc = new Map<string, string>();
  const triggers = new Map<string, string>();

  for (const m of inner.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const name = attr(tag, 'name');
    if (!name) continue;
    const type = (attr(tag, 'type') ?? 'text').toLowerCase();
    const value = attr(tag, 'value') ?? '';
    if (type === 'submit' || type === 'button' || type === 'image') {
      buttons.push({ name, value });
      continue;
    }
    if ((type === 'checkbox' || type === 'radio') && !/\schecked\b/i.test(tag)) continue;
    const desc = attr(tag, 'data-ebv-desc');
    if (desc && type !== 'hidden') inputsByDesc.set(desc, name);
    const trigger = attr(tag, 'data-ebv-value');
    if (type === 'hidden' && trigger !== null) triggers.set(name, trigger);
    fields.push([name, value]);
  }

  const selects = new Map<string, EbaseSelect>();
  for (const m of inner.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const name = attr(m[1], 'name');
    if (!name) continue;
    const options = [...m[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map(o => ({
      value: attr(o[1], 'value') ?? textOf(o[2]),
      text: textOf(o[2]),
      selected: /\sselected\b/i.test(o[1]),
    }));
    const chosen = options.find(o => o.selected) ?? options[0];
    if (chosen) fields.push([name, chosen.value]);
    selects.set(attr(m[1], 'data-ebv-desc') ?? name, {
      name,
      changeAction: attr(m[1], 'data-ebv-changeaction'),
      options: options.map(({ value, text }) => ({ value, text })),
    });
  }

  return { action, fields, buttons, selects, inputsByDesc, triggers };
}

function formBody(form: EbaseForm, overrides: Record<string, string>, button?: { name: string; value: string }): URLSearchParams {
  const body = new URLSearchParams();
  for (const [k, v] of form.fields) body.append(k, k in overrides ? overrides[k] : v);
  for (const [k, v] of Object.entries(overrides)) if (!body.has(k)) body.append(k, v);
  if (button) body.append(button.name, button.value);
  return body;
}

async function submit(
  session: EbaseSession,
  page: Page,
  form: EbaseForm,
  overrides: Record<string, string>,
  button?: { name: string; value: string },
): Promise<Page | null> {
  return session.request(new URL(form.action, page.url).toString(), {
    method: 'POST',
    body: formBody(form, overrides, button),
    referer: page.url,
  });
}

const ADDRESS_SELECT = 'Select Address';

/** Open the form and search a postcode; returns the address-select page. */
async function searchPostcode(
  session: EbaseSession,
  postcode: string,
): Promise<{ page: Page; form: EbaseForm; select: EbaseSelect } | null> {
  const start = await session.request(FORM_URL);
  if (!start) return null;
  const form = parseEbaseForm(start.html);
  const input = form?.inputsByDesc.get('Postcode');
  const find = form?.buttons.find(b => /find\s*address/i.test(b.value));
  if (!form || !input || !find) {
    console.error(`[${TAG}] postcode form not found`);
    return null;
  }

  const page = await submit(session, start, form, { [input]: normalisePostcode(postcode) }, find);
  if (!page) return null;
  const next = parseEbaseForm(page.html);
  const select = next?.selects.get(ADDRESS_SELECT);
  if (!next || !select) return null;
  return { page, form: next, select };
}

/**
 * Turn the Ebase "Select Address" options into addresses. Option values are
 * 0-based row indices, so "0" is the first real address (often the only one);
 * only the placeholder option has an empty value.
 */
export function addressesFromOptions(
  options: ReadonlyArray<{ value: string; text: string }>,
  postcode: string,
): BinAddress[] {
  const pc = postcode.trim().toUpperCase();
  return options
    .filter(o => o.value !== '' && o.text.trim() && !/^\s*(please\s+)?select\b/i.test(o.text))
    .map(o => ({ uprn: o.text.trim(), display: o.text.trim(), postcode: pc }));
}

// ── Results parsing ──────────────────────────────────────────────────────────

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/non[\s-]*recycl|residual|general|black\s*bag|refuse|rubbish/i, 'general'],
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical|hygiene|ahp|absorbent|nappy|nappies/i, 'clinical'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, type] of TYPE_MAP) if (re.test(text)) return type;
  return 'other';
}

// Ceredigion's own bins: clear recycling bags, a food caddy, black-bag
// non-recyclable waste and a glass box.
const COLOUR_MAP: Array<[RegExp, string]> = [
  [/clear/i, 'clear'],
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/silver|grey|gray/i, 'grey'],
  [/orange/i, 'orange'],
];

function inferColour(text: string, binType: BinCollection['bin_type']): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(text)) return c;
  if (binType === 'general') return 'black';
  return 'unknown';
}

function scheduleFrequency(heading: string): BinCollection['frequency'] {
  const generic = inferFrequency(heading);
  if (generic !== 'unknown') return generic;
  if (/every\s+(?:four|4)\s+weeks?|monthly/i.test(heading)) return 'monthly';
  return 'unknown';
}

/**
 * Parse the REFUSE_DATES page. Each schedule is an "mb-3" panel holding a
 * heading and a "Next collection:" line; the bins on that schedule are the
 * "waste_image" blocks that follow it, up to the next schedule panel.
 */
export function parseResultsHtml(html: string, now: Date = new Date()): BinCollection[] {
  const panelRe = /<div\b[^>]*class="[^"]*\bmb-3\b[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  const panels: Array<{ start: number; end: number; inner: string }> = [];
  for (const m of html.matchAll(panelRe)) {
    if (!/next\s+collection\s*:/i.test(m[1])) continue;
    panels.push({ start: m.index!, end: m.index! + m[0].length, inner: m[1] });
  }

  const collections: BinCollection[] = [];
  panels.forEach((panel, i) => {
    const text = textOf(panel.inner);
    const dateText = text.match(/next\s+collection\s*:\s*(.+)$/i)?.[1] ?? '';
    // "Monday 21st December" → parseUkDate handles the weekday prefix.
    const date = parseUkDate(dateText.replace(/^([A-Za-z]+)\s+(?=\d)/, '$1, '), now);
    if (!date) return;
    const heading = text.replace(/next\s+collection\s*:.*$/i, '').trim();
    const frequency = scheduleFrequency(heading);

    const segEnd = i + 1 < panels.length ? panels[i + 1].start : html.length;
    const segment = html.slice(panel.end, segEnd);
    const labels: string[] = [];
    for (const w of segment.matchAll(/<div\b[^>]*class="[^"]*\bwaste_image\b[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)) {
      const span = w[1].match(/<span\b[^>]*>([\s\S]*?)<\/span>/i);
      const img = w[1].match(/<img\b[^>]*>/i);
      const label = (span ? textOf(span[1]) : '') || (img ? attr(img[0], 'aria-label') ?? attr(img[0], 'alt') ?? '' : '');
      if (label) labels.push(label);
    }

    if (labels.length === 0) {
      collections.push({ bin_type: 'other', date, colour: 'unknown', frequency, notes: heading || undefined });
      return;
    }
    for (const label of labels) {
      const bin_type = inferBinType(label);
      collections.push({
        bin_type,
        date,
        colour: inferColour(label, bin_type),
        frequency,
        notes: label.slice(0, 200),
      });
    }
  });

  const seen = new Set<string>();
  return collections
    .filter(c => {
      const key = `${c.date}:${c.bin_type}:${c.notes ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ── Adapter ──────────────────────────────────────────────────────────────────

function norm(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

export const ceredigionAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    try {
      const found = await searchPostcode(new EbaseSession(), postcode);
      return found ? addressesFromOptions(found.select.options, normalisePostcode(postcode)) : [];
    } catch (err) {
      console.error(`[${TAG}] lookupAddresses error:`, String(err));
      return [];
    }
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    try {
      const session = new EbaseSession();
      const found = await searchPostcode(session, address.postcode);
      if (!found) return [];
      const { page, form, select } = found;

      const candidates = select.options.filter(o => o.value !== '');
      const target = norm(address.uprn || address.display);
      const option = candidates.find(o => norm(o.text) === target)
        ?? candidates.find(o => norm(o.text) === norm(address.display));
      if (!option) return [];

      const overrides: Record<string, string> = { [select.name]: option.value };
      if (select.changeAction) overrides[select.changeAction] = form.triggers.get(select.changeAction) ?? 'X';
      const chosen = await submit(session, page, form, overrides);
      if (!chosen) return [];

      let results = chosen;
      if (!/next\s+collection\s*:/i.test(chosen.html)) {
        const chosenForm = parseEbaseForm(chosen.html);
        const next = chosenForm?.buttons.find(b => /^\s*next\s*$/i.test(b.value));
        if (!chosenForm || !next) return [];
        const after = await submit(session, chosen, chosenForm, {}, next);
        if (!after) return [];
        results = after;
      }
      return parseResultsHtml(results.html);
    } catch (err) {
      console.error(`[${TAG}] getCollections error:`, String(err));
      return [];
    }
  },
};

export { GSS_CODE as CEREDIGION_GSS_CODE };
