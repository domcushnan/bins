/**
 * Kirklees Metropolitan Borough Council bin day adapter.
 * GSS: E08000034
 *
 * Firmstep / Jadu self-service portal at my.kirklees.gov.uk.
 * Hybrid: hand-rolled placeholder UX for lookupAddresses (the apibroker
 * has no working postcode→UPRN method); sessionFlowAdapter for the
 * collection lookup (auth-session GET → POST apibroker/runLookup with sid).
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E08000034';

const BASE_URL = 'https://my.kirklees.gov.uk';
const AUTH_URL = `${BASE_URL}/authapi/isauthenticated`;
const LOOKUP_URL = `${BASE_URL}/apibroker/runLookup`;
const FORM_NAME = 'Bins_and_recycling___Manage_your_bins';
const LOOKUP_ID = '65e08e60b299d';

interface KirkleesSession { sid: string }

interface FirmstepRow { label?: string; NextCollectionDate?: string }
interface FirmstepRunLookup {
  integration?: { transformed?: { rows_data?: Record<string, FirmstepRow> } };
}

async function acquireSession(): Promise<KirkleesSession | null> {
  const params = new URLSearchParams({
    uri: `https://my.kirklees.gov.uk/service/${FORM_NAME}`,
    hostname: 'my.kirklees.gov.uk',
    withCredentials: 'true',
  });
  try {
    const res = await fetch(`${AUTH_URL}?${params}`, {
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { 'auth-session'?: string };
    return json['auth-session'] ? { sid: json['auth-session'] } : null;
  } catch {
    return null;
  }
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycl.*food|food.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|refuse|black|grey|residual|rubbish|wheelie/i, 'general'],
];

function inferBinType(label: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(label)) return t;
  return 'other';
}

function inferColour(label: string): string {
  if (/black/i.test(label)) return 'black';
  if (/blue/i.test(label)) return 'blue';
  if (/green/i.test(label)) return 'green';
  if (/brown/i.test(label)) return 'brown';
  if (/purple/i.test(label)) return 'purple';
  if (/red/i.test(label)) return 'red';
  if (/grey|gray|silver/i.test(label)) return 'grey';
  // Council colour scheme defaults
  const t = inferBinType(label);
  if (t === 'general') return 'black';
  if (t === 'recycling') return 'blue';
  if (t === 'garden') return 'brown';
  if (t === 'food') return 'green';
  return 'unknown';
}

const sessionImpl = sessionFlowAdapter<KirkleesSession>({
  gss_code: GSS_CODE,
  acquireSession,

  // lookupAddresses below is hand-rolled (placeholder UX), so addressUrl /
  // parseAddresses here are unreachable in practice.
  addressUrl: () => `${BASE_URL}/`,
  parseAddresses: () => [],

  collectionUrl: (_address, session) => {
    const params = new URLSearchParams({
      id: LOOKUP_ID,
      repeat_against: '',
      noRetry: 'false',
      getOnlyTokens: 'undefined',
      log_id: '',
      app_name: 'AF-Renderer::Self',
      _: String(Date.now()),
      sid: session.sid,
    });
    return `${LOOKUP_URL}?${params}`;
  },
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Origin': BASE_URL,
      'Referer': `${BASE_URL}/service/${FORM_NAME}`,
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      formValues: { Search: { validatedUPRN: { value: address.uprn } } },
    }),
  }),

  parseCollections: (text): BinCollection[] => {
    let json: FirmstepRunLookup;
    try { json = JSON.parse(text) as FirmstepRunLookup; } catch { return []; }

    const rows = json.integration?.transformed?.rows_data;
    if (!rows) return [];

    const out: BinCollection[] = [];
    for (const row of Object.values(rows)) {
      const label = String(row.label ?? '').trim();
      const iso = String(row.NextCollectionDate ?? '').slice(0, 10);
      if (!label || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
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

export const kirkleesAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    // Kirklees apibroker has no working postcode→UPRN; surface the UPRN-finder hint.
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

export { GSS_CODE as KIRKLEES_GSS_CODE };
