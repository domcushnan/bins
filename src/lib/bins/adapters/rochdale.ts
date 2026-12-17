/**
 * Rochdale Metropolitan Borough Council bin day adapter.
 * GSS: E08000005
 *
 * Granicus AchieveForms apibroker — hybrid placeholder-UX + sessionFlowAdapter
 * via shared _firmstep helpers. Adds a Bartec token round-trip (mirroring
 * aberdeen) between the auth-session acquisition and the collection lookup.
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

export const GSS_CODE = 'E08000005';

const BASE_URL = 'https://rochdale-self.achieveservice.com';
const SERVICE_NAME = 'Bins___view_your_waste_collection_calendar';
const TOKEN_LOOKUP_ID = '6846c784a46b5';
const COLLECTIONS_LOOKUP_ID = '686e9147a867e';
const WINDOW_DAYS = 60;

interface RochdaleSession extends FirmstepSession {
  bartecToken: string;
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type'], string]> = [
  [/general\s+waste|refuse/i,            'general',   'grey'],
  [/food\s+and\s+garden|garden.*food/i,  'garden',    'brown'],
  [/garden/i,                             'garden',    'brown'],
  [/food/i,                               'food',      'green'],
  [/glass/i,                              'glass',     'green'],
  [/paper|card|cardboard/i,              'recycling', 'green'],
  [/recycl/i,                             'recycling', 'blue'],
  [/clinical|medical/i,                   'clinical',  'purple'],
];

function inferBinType(raw: string): { bin_type: BinCollection['bin_type']; colour: string } {
  for (const [pattern, bin_type, colour] of BIN_TYPE_MAP) {
    if (pattern.test(raw)) return { bin_type, colour };
  }
  return { bin_type: 'other', colour: 'unknown' };
}

function parseBartecDate(raw: string): string | null {
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

async function acquireRochdaleSession(): Promise<RochdaleSession | null> {
  const base = await acquireFirmstepSession(BASE_URL, SERVICE_NAME);
  if (!base) return null;

  // Token lookup: POST runLookup with no body.
  const tokenRes = await fetch(firmstepLookupUrl(BASE_URL, TOKEN_LOOKUP_ID, base), {
    method: 'POST',
    headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, base),
  }).catch(() => null);
  if (!tokenRes || !tokenRes.ok) return null;

  const tokenText = await tokenRes.text().catch(() => '');
  const tokenRow = firmstepRowsData(tokenText)['0'];
  const bartecToken = typeof tokenRow?.['bartecToken'] === 'string' ? tokenRow['bartecToken'] : '';
  if (!bartecToken) return null;

  return { ...base, bartecToken };
}

const sessionImpl = sessionFlowAdapter<RochdaleSession>({
  gss_code: GSS_CODE,
  acquireSession: acquireRochdaleSession,

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (_address, session) =>
    firmstepLookupUrl(BASE_URL, COLLECTIONS_LOOKUP_ID, session),
  collectionRequestInit: (address, session) => {
    const now = new Date();
    const dateMin = now.toISOString().slice(0, 10);
    const dateMax = new Date(now.getTime() + WINDOW_DAYS * 86400000)
      .toISOString().slice(0, 10);
    return {
      method: 'POST',
      headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
      body: JSON.stringify({
        formValues: {
          'Location details': {
            propertyUPRN:    { value: address.uprn },
            postcode_search: { value: (address.postcode ?? '').trim().toUpperCase() },
            bartecToken:     { value: session.bartecToken },
            dateMinimum:     { value: dateMin },
            dateMaximum:     { value: dateMax },
          },
        },
      }),
    };
  },

  parseCollections: (text): BinCollection[] => {
    const rows = firmstepRowsData(text);
    const today = new Date().toISOString().slice(0, 10);
    const out: BinCollection[] = [];
    const seen = new Set<string>();

    for (const row of Object.values(rows)) {
      const binType = typeof row['bartecBinType'] === 'string' ? row['bartecBinType'] : '';
      const startDate = typeof row['bartecBinStartDate'] === 'string' ? row['bartecBinStartDate'] : '';
      if (!binType || !startDate) continue;

      const iso = parseBartecDate(startDate);
      if (!iso || iso < today) continue;

      const { bin_type, colour } = inferBinType(binType);
      const key = `${iso}:${bin_type}:${binType}`;
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({ bin_type, date: iso, colour, frequency: 'fortnightly', notes: binType });
    }
    return out;
  },

  dedupe: false,
});

export const rochdaleAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const clean = postcode.trim().toUpperCase();
    return [{
      uprn: '',
      display: `${clean} — enter your UPRN (find it at findmyaddress.co.uk)`,
      postcode: clean,
    }];
  },
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as ROCHDALE_GSS_CODE };
