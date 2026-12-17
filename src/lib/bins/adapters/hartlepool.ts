/**
 * Hartlepool Borough Council bin day adapter.
 * GSS: E06000001
 *
 * Granicus/Firmstep AchieveService — hybrid placeholder-UX +
 * sessionFlowAdapter wired via the shared _firmstep helpers.
 *
 * Collection lookup flow:
 *   1. acquireFirmstepSession → sid
 *   2. POST /apibroker/runLookup?id=5ec67e019ffdd&sid=...
 *      Body: { formValues: { "Section 1": { collectionLocationUPRN: { value: UPRN } } } }
 *   3. Parse rows_data["0"]["HTMLCollectionDatesText"] — HTML <span>s of
 *      "<bin type> <DD/MM/YYYY>".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections, parseUkDate } from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupUrl,
  firmstepLookupHeaders,
  firmstepRowsData,
  type FirmstepSession,
} from './_firmstep';

export const GSS_CODE = 'E06000001';

const BASE_URL = 'https://online.hartlepool.gov.uk';
const SERVICE_NAME = 'Refuse_and_recycling___check_bin_day';
const LOOKUP_ID = '5ec67e019ffdd';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl|paper|card|plastic|metal/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/general|residual|refuse|black|grey|rubbish|household/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  // Hartlepool defaults
  const t = inferBinType(text);
  if (t === 'general') return 'green'; // green wheelie = general waste here
  if (t === 'recycling') return 'blue';
  if (t === 'food') return 'brown';
  if (t === 'garden') return 'brown';
  return 'unknown';
}

const sessionImpl = sessionFlowAdapter<FirmstepSession>({
  gss_code: GSS_CODE,
  acquireSession: () => acquireFirmstepSession(BASE_URL, SERVICE_NAME),

  // lookupAddresses replaced below by the hand-rolled placeholder UX.
  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (_address, session) => firmstepLookupUrl(BASE_URL, LOOKUP_ID, session),
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
    body: JSON.stringify({
      formValues: {
        'Section 1': { collectionLocationUPRN: { value: address.uprn } },
      },
    }),
  }),

  parseCollections: (text): BinCollection[] => {
    const rows = firmstepRowsData(text);
    const html = String(rows['0']?.['HTMLCollectionDatesText'] ?? '');
    if (!html) return [];

    const today = new Date().toISOString().slice(0, 10);
    const out: BinCollection[] = [];
    const seen = new Set<string>();

    // Each entry: <span>{bin type tokens} {DD/MM/YYYY or DD May YYYY}</span>
    const spanRe = /<span[^>]*>([\s\S]*?)<\/span>/gi;
    let m: RegExpExecArray | null;
    while ((m = spanRe.exec(html)) !== null) {
      const fullText = m[1].replace(/<[^>]+>/g, '').trim();
      if (!fullText) continue;

      const parts = fullText.split(/\s+/);
      if (parts.length < 2) continue;
      const rawDate = parts[parts.length - 1];
      const iso = parseUkDate(rawDate);
      if (!iso || iso < today) continue;

      const label = parts.slice(0, -1).join(' ');
      const key = `${iso}:${label}`;
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({
        bin_type: inferBinType(label),
        date: iso,
        colour: inferColour(label),
        frequency: 'fortnightly',
        notes: label,
      });
    }
    return dedupeCollections(out);
  },

  dedupe: false,
});

export const hartlepoolAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    return [
      {
        uprn: '',
        display: `${pc} — enter your UPRN (find it at findmyaddress.co.uk)`,
        postcode: pc,
      },
    ];
  },
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as HARTLEPOOL_GSS_CODE };
