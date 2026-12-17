/**
 * Milton Keynes City Council bin day adapter.
 * GSS: E06000042
 *
 * Idox/AchieveService — hybrid placeholder UX + sessionFlowAdapter for
 * the Waste Collection Round Checker form via shared _firmstep helpers.
 *
 * Collection lookup flow:
 *   1. acquireFirmstepSession → sid
 *   2. POST /apibroker/runLookup?id=64d9feda3a507&sid=...
 *      Body: { formValues: { "Section 1": { uprnCore: { value: UPRN } } } }
 *   3. rows_data has ServiceName / TaskTypeName + NextInstance (YYYY-MM-DD).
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

export const GSS_CODE = 'E06000042';

const BASE_URL = 'https://mycouncil.milton-keynes.gov.uk';
const SERVICE_NAME = 'Waste_Collection_Round_Checker';
const LOOKUP_ID = '64d9feda3a507';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|domestic|residual|rubbish|black|grey|gray|refuse/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|general|domestic|residual|refuse|grey|gray/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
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
      formValues: { 'Section 1': { uprnCore: { value: address.uprn } } },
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
      const serviceLabel = String(
        row['ServiceName'] ?? row['AssetTypeName'] ?? row['TaskTypeName'] ?? '',
      );
      const nextDate = String(row['NextInstance'] ?? '').slice(0, 10);
      if (!nextDate || nextDate < today || nextDate > cutoffStr) continue;

      out.push({
        bin_type: inferBinType(serviceLabel),
        date: nextDate,
        colour: inferColour(serviceLabel),
        frequency: /food|garden/i.test(serviceLabel) ? 'weekly' : 'fortnightly',
        notes: serviceLabel || undefined,
      });
    }

    // Adapter-specific dedup: keep distinct service labels on the same date.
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

export const miltonKeynesAdapter: BinAdapter = {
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

export { GSS_CODE as MILTON_KEYNES_GSS_CODE };
