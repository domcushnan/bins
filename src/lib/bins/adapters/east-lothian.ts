/**
 * East Lothian Council bin adapter.
 * GSS: S12000010
 *
 * LocalGov Drupal waste-collection module on collectiondates.eastlothian.gov.uk.
 * Uses sessionFlowAdapter: prefetches form_build_id + session cookie, then
 * POSTs the postcode form for addresses and GETs the schedule page for
 * collections.
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';

const BASE_URL = 'https://collectiondates.eastlothian.gov.uk';
const FORM_PATH = '/waste-collection-schedule';

interface ElSession {
  cookies: string;
  formBuildId: string;
}

async function acquireSession(): Promise<ElSession | null> {
  const res = await fetch(`${BASE_URL}${FORM_PATH}`, {
    headers: {
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-GB,en;q=0.9',
    },
  }).catch(() => null);
  if (!res || !res.ok) return null;

  const html = await res.text().catch(() => '');
  const buildIdMatch = html.match(/name="form_build_id"\s+value="([^"]+)"/);
  if (!buildIdMatch) return null;

  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookies = setCookie
    .split(',')
    .map(c => c.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');

  return { cookies, formBuildId: buildIdMatch[1] };
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food\s+waste\s+and\s+recycl/i, 'recycling'],
  [/food\s+waste/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/non.recycl|general|residual|refuse|landfill/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/food.*recycl|recycl.*food/i, 'blue'],
  [/food/i, 'green'],
  [/recycl/i, 'blue'],
  [/garden/i, 'brown'],
  [/glass/i, 'green'],
  [/general|non.recycl|refuse/i, 'grey'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

export const eastLothianAdapter = sessionFlowAdapter<ElSession>({
  gss_code: 'S12000010',
  acquireSession,

  addressUrl: () => `${BASE_URL}${FORM_PATH}`,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': session.cookies,
      'Referer': `${BASE_URL}${FORM_PATH}`,
    },
    body: new URLSearchParams({
      postcode,
      op: 'Find',
      form_build_id: session.formBuildId,
      form_id: 'localgov_waste_collection_postcode_form',
    }).toString(),
    redirect: 'follow',
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const optRe = /<option\s+value="(\d+)">(.*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(html)) !== null) {
      const display = m[2].replace(/&amp;/g, '&').replace(/&#\d+;/g, '').trim();
      if (m[1] && display) out.push({ uprn: m[1], display, postcode });
    }
    return out;
  },

  collectionUrl: (address) =>
    `${BASE_URL}${FORM_PATH}/view/${encodeURIComponent(address.uprn)}`,

  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const dayRe = /<li\s+class="waste-collection__day">([\s\S]*?)<\/li>/gi;
    let dayMatch: RegExpExecArray | null;
    while ((dayMatch = dayRe.exec(html)) !== null) {
      const inner = dayMatch[1];
      const dateMatch = inner.match(/<time\s+datetime="(\d{4}-\d{2}-\d{2})"/i);
      if (!dateMatch) continue;
      const typeMatch = inner.match(/waste-collection__day--type[^>]*>\s*([\s\S]*?)\s*<\/span>/i);
      if (!typeMatch) continue;
      const rawType = typeMatch[1].replace(/<[^>]+>/g, '').trim();
      out.push({
        bin_type: inferBinType(rawType),
        date: dateMatch[1],
        colour: inferColour(rawType),
        frequency: 'weekly',
        notes: rawType || undefined,
      });
    }
    return dedupeCollections(out);
  },

  baseHeaders: { 'Accept-Language': 'en-GB,en;q=0.9' },
  dedupe: false,
});

export const EAST_LOTHIAN_GSS_CODE = 'S12000010';
