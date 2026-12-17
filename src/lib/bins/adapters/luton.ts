/**
 * Luton Borough Council bin day adapter.
 * GSS: E06000032
 *
 * Idox/govService AchieveService — hybrid placeholder UX +
 * sessionFlowAdapter via shared _firmstep helpers.
 *
 * Collection lookup flow:
 *   1. acquireFirmstepSession → sid
 *   2. POST /apibroker/runLookup?id=65cb710f8d525&sid=...
 *      Body: { formValues: { "Find my bin collection date": { id: { value: "1-{UPRN}" } } } }
 *   3. rows_data entries have an `html` field — <tr><td>Date</td><td>BinType</td></tr> rows.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import {
  acquireFirmstepSession,
  firmstepLookupUrl,
  firmstepLookupHeaders,
  firmstepRowsData,
  type FirmstepSession,
} from './_firmstep';

export const GSS_CODE = 'E06000032';

const BASE_URL = 'https://myforms.luton.gov.uk';
const SERVICE_NAME = 'Find_my_bin_collection_date';
const LOOKUP_ID = '65cb710f8d525';

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|domestic|residual|rubbish|black|grey|gray|refuse/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|general|domestic|residual|refuse/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

function parseLutonDate(raw: string): string | null {
  const slash = raw.match(/(\d{1,2})\/(\d{2})\/(\d{4})/);
  if (slash) return `${slash[3]}-${slash[2]}-${slash[1].padStart(2, '0')}`;
  const word = raw.match(/(\d{1,2})\s+(\w+)\s+(\d{4})/);
  if (word) {
    const mo = MONTHS[word[2].toLowerCase()];
    if (mo) return `${word[3]}-${mo}-${word[1].padStart(2, '0')}`;
  }
  return null;
}

const sessionImpl = sessionFlowAdapter<FirmstepSession>({
  gss_code: GSS_CODE,
  acquireSession: () => acquireFirmstepSession(BASE_URL, SERVICE_NAME),

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (_address, session) => firmstepLookupUrl(BASE_URL, LOOKUP_ID, session),
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
    body: JSON.stringify({
      formValues: {
        'Find my bin collection date': { id: { value: `1-${address.uprn}` } },
      },
    }),
  }),

  parseCollections: (text): BinCollection[] => {
    const rows = firmstepRowsData(text);
    const today = new Date().toISOString().slice(0, 10);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const out: BinCollection[] = [];
    for (const row of Object.values(rows)) {
      const html = String(row['html'] ?? row['display'] ?? row['table'] ?? '');
      if (!html) continue;

      const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      let tr: RegExpExecArray | null;
      while ((tr = trRe.exec(html)) !== null) {
        const cells = (tr[1].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) ?? [])
          .map(td => td.replace(/<[^>]+>/g, '').trim());
        if (cells.length < 2) continue;
        const iso = parseLutonDate(cells[0] ?? '');
        if (!iso || iso < today || iso > cutoffStr) continue;
        const label = cells[1] ?? '';
        out.push({
          bin_type: inferBinType(label),
          date: iso,
          colour: inferColour(label),
          frequency: 'fortnightly',
          notes: label || undefined,
        });
      }
    }

    const seen = new Set<string>();
    return out.filter(c => {
      const key = `${c.date}:${c.bin_type}:${c.notes ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  },

  dedupe: false,
});

export const lutonAdapter: BinAdapter = {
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

export { GSS_CODE as LUTON_GSS_CODE };
