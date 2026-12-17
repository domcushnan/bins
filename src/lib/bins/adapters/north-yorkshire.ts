/**
 * North Yorkshire Council bin day adapter.
 * GSS: E06000065
 *
 * The council's bin calendar (www.northyorks.gov.uk/bin-calendar/lookup) is a
 * Drupal form backed by an OS Data Hub address finder. No browser needed:
 *
 *   1. GET  /bin-calendar/lookup → form_build_id for bin_calendar_lookup_form
 *   2. Addresses: POST /bin-calendar/lookup?ajax_form=1&_wrapper_format=drupal_ajax
 *        (the form's own "Find address" AJAX call) → Drupal AJAX commands; the
 *        `invoke showResults` command carries { uprn: label } with a "0"
 *        placeholder. A postcode it can't match gets a "We couldn't find your
 *        address" message instead.
 *   3. Schedule: POST /bin-calendar/lookup with the chosen UPRN and
 *        submit=Continue → 303 to /bin-calendar/{area}/results/{uprn}, where
 *        {area} is the former district the property falls in ("ooa" when it
 *        is outside the county). The results page then loads
 *        {that path}/ajax, whose insert command holds a table of the next
 *        three months: date | weekday | streams separated by <br>.
 *
 * The area is only known from the redirect, so getCollections repeats the
 * small form flow for each lookup. Bin colours differ between the former
 * districts and the page doesn't name them, so colour is "unknown".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, parseUkDate, safeFetch } from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E06000065';
const ORIGIN = 'https://www.northyorks.gov.uk';
const LOOKUP_URL = `${ORIGIN}/bin-calendar/lookup`;
const FORM_ID = 'bin_calendar_lookup_form';
const TAG = 'north-yorkshire';

interface DrupalAjaxCommand {
  command?: string;
  method?: string;
  selector?: string;
  data?: unknown;
  args?: unknown[];
  new?: string;
}

/** form_build_id of the bin calendar form (not the site search form). */
export function extractFormBuildId(html: string): string | null {
  const form = /<form\b[^>]*id="bin-calendar-lookup-form"[^>]*>([\s\S]*?)<\/form>/i.exec(html);
  if (!form) return null;
  const m =
    /name="form_build_id"[^>]*value="([^"]+)"/.exec(form[1]) ??
    /value="([^"]+)"[^>]*name="form_build_id"/.exec(form[1]);
  return m ? m[1] : null;
}

function parseCommands(text: string): DrupalAjaxCommand[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('North Yorkshire: unexpected AJAX response');
  }
  if (!Array.isArray(data)) throw new Error('North Yorkshire: unexpected AJAX response');
  return data as DrupalAjaxCommand[];
}

function insertedHtml(commands: DrupalAjaxCommand[]): string {
  return commands
    .filter(c => c.command === 'insert' && typeof c.data === 'string')
    .map(c => c.data as string)
    .join('\n');
}

/** Turn the "Find address" AJAX commands into addresses. */
export function parseAddressCommands(commands: DrupalAjaxCommand[], postcode: string): BinAddress[] {
  const results = commands.find(c => c.command === 'invoke' && c.method === 'showResults');
  if (results) {
    const map = results.args?.[0];
    if (!map || typeof map !== 'object') return [];
    return Object.entries(map as Record<string, unknown>)
      .filter(([uprn, label]) => /^\d+$/.test(uprn) && uprn !== '0' && typeof label === 'string')
      .map(([uprn, label]) => ({ uprn, display: decodeHtmlText(label as string), postcode }));
  }
  const html = insertedHtml(commands);
  if (/couldn.t find your address/i.test(decodeHtmlText(html))) return [];
  throw new Error('North Yorkshire: unexpected address response');
}

const STREAMS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/garden/i, 'garden'],
  [/household|general|refuse|residual|rubbish|non.?recycl/i, 'general'],
  [/food/i, 'food'],
  [/recycl|paper|card|glass|plastic|\bcans?\b|carton|metal/i, 'recycling'],
];

function streamType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of STREAMS) if (re.test(text)) return t;
  return 'other';
}

/** Parse the results fragment. Returns [] when the council has no dates for the property. */
export function parseResultsHtml(html: string, today: string = londonToday()): BinCollection[] {
  const text = decodeHtmlText(html);
  if (!/upcoming-collection/.test(html)) {
    if (/couldn.t find your waste collection dates|isn.t in our area/i.test(text)) return [];
    throw new Error('North Yorkshire: schedule unavailable');
  }
  const out: BinCollection[] = [];
  const seen = new Set<string>();
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let row: RegExpExecArray | null;
  while ((row = rowRe.exec(html)) !== null) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
    if (cells.length < 3) continue;
    const date = parseUkDate(decodeHtmlText(cells[0]));
    if (!date || date < today) continue;
    for (const part of cells[2].split(/<br\s*\/?>/i)) {
      const label = decodeHtmlText(part);
      if (!label) continue;
      const key = `${date}|${label.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        bin_type: streamType(label),
        date,
        colour: 'unknown',
        frequency: 'unknown',
        notes: label,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function getFormBuildId(): Promise<string> {
  const res = await safeFetch(LOOKUP_URL, { tag: TAG });
  if (!res) throw new Error('North Yorkshire: lookup page failed (network)');
  if (!res.ok) throw new Error(`North Yorkshire: lookup page HTTP ${res.status}`);
  const id = extractFormBuildId(await res.text());
  if (!id) throw new Error('North Yorkshire: no form on lookup page');
  return id;
}

export const northYorkshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const formBuildId = await getFormBuildId();
    const res = await safeFetch(`${LOOKUP_URL}?ajax_form=1&_wrapper_format=drupal_ajax`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
      body: new URLSearchParams({
        postcode,
        form_build_id: formBuildId,
        form_id: FORM_ID,
        _triggering_element_name: 'op',
        _triggering_element_value: 'Find address',
        op: 'Find address',
        _drupal_ajax: '1',
      }).toString(),
      tag: TAG,
    });
    if (!res) throw new Error('North Yorkshire: address lookup failed (network)');
    if (!res.ok) throw new Error(`North Yorkshire: address lookup HTTP ${res.status}`);
    return parseAddressCommands(parseCommands(await res.text()), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('North Yorkshire: invalid UPRN');
    const formBuildId = await getFormBuildId();
    const submit = await safeFetch(LOOKUP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        postcode: normalisePostcode(address.postcode),
        select_address: address.uprn,
        selected_address: address.uprn,
        form_build_id: formBuildId,
        form_id: FORM_ID,
        submit: 'Continue',
      }).toString(),
      redirect: 'manual',
      tag: TAG,
    });
    if (!submit) throw new Error('North Yorkshire: address submit failed (network)');
    const location = submit.headers.get('location') ?? '';
    const results = /\/bin-calendar\/[^/?#]+\/results\/\d+/.exec(location);
    if (submit.status < 300 || submit.status >= 400 || !results) {
      throw new Error(`North Yorkshire: address submit HTTP ${submit.status}`);
    }

    const res = await safeFetch(`${ORIGIN}${results[0]}/ajax`, {
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
      tag: TAG,
    });
    if (!res) throw new Error('North Yorkshire: schedule lookup failed (network)');
    if (!res.ok) throw new Error(`North Yorkshire: schedule lookup HTTP ${res.status}`);
    return parseResultsHtml(insertedHtml(parseCommands(await res.text())));
  },
};

export { GSS_CODE as NORTH_YORKSHIRE_GSS_CODE };
