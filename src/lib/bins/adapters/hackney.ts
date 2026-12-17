/**
 * London Borough of Hackney bin day adapter.
 * GSS: E09000012
 *
 * Alloy waste API via IEG4. Address: POST /property/opensearch.
 * Collection: GET /alloywastepages/getproperty/{systemId} returns a
 * comma-separated bin-id list; for each id the factory's async
 * parseCollections does the N×3 nested fetches
 * (getbin → getcollection → getworkflow) to resolve dates.
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E09000012';

// The path key comes from Hackney's public bin-day page; supply it as
// HACKNEY_WASTE_API_KEY.
function baseUrl(): string {
  const key = process.env.HACKNEY_WASTE_API_KEY;
  if (!key) throw new Error('Hackney adapter not configured (HACKNEY_WASTE_API_KEY)');
  return `https://waste-api-hackney-live.ieg4.net/${key}`;
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface AddressSummary {
  summary: string;
  systemId: string;
  uprn: string;
  postcode: string;
}

interface PropertyResponse {
  providerSpecificFields?: {
    attributes_wasteContainersAssignableWasteContainers?: string | null;
  };
  wasteContainersAssignableWasteContainers?: string | null;
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/rubbish|domestic|general|residual|black|grey/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black|rubbish|domestic/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

async function apiFetch<T>(path: string): Promise<T | null> {
  const res = await fetch(`${baseUrl()}${path}`, {
    headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  try { return (await res.json()) as T; } catch { return null; }
}

export const hackneyAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => `${baseUrl()}/property/opensearch`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json',
    },
    body: JSON.stringify({ Postcode: postcode }),
  }),
  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as { addressSummaries?: AddressSummary[] };
    if (!Array.isArray(data.addressSummaries)) return [];
    return data.addressSummaries.map(a => ({
      uprn: a.systemId,
      display: a.summary.trim().replace(/\s+/g, ' '),
      postcode: a.postcode || postcode,
    }));
  },

  collectionUrl: (address) => `${baseUrl()}/alloywastepages/getproperty/${address.uprn}`,
  parseCollections: async (json): Promise<BinCollection[]> => {
    const property = json as PropertyResponse;
    const binIdsRaw =
      property.providerSpecificFields?.attributes_wasteContainersAssignableWasteContainers ??
      property.wasteContainersAssignableWasteContainers;
    if (!binIdsRaw) return [];

    const binIds = binIdsRaw.split(',').map(s => s.trim()).filter(Boolean);
    const today = new Date().toISOString().slice(0, 10);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const out: BinCollection[] = [];
    for (const binId of binIds) {
      const binData = await apiFetch<{ subTitle?: string; title?: string }>(
        `/alloywastepages/getbin/${binId}`,
      );
      const binLabel = binData?.subTitle ?? binData?.title ?? '';

      const collData = await apiFetch<{ scheduleCodeWorkflowIDs?: string[] }>(
        `/alloywastepages/getcollection/${binId}`,
      );
      const workflowId = collData?.scheduleCodeWorkflowIDs?.[0];
      if (!workflowId) continue;

      const workflowData = await apiFetch<{ trigger?: { dates?: string[] } }>(
        `/alloywastepages/getworkflow/${workflowId}`,
      );
      const dates = workflowData?.trigger?.dates;
      if (!dates) continue;

      const bin_type = inferBinType(binLabel);
      const colour = inferColour(binLabel);

      const futureDates = dates
        .map(d => d.slice(0, 10))
        .filter(d => d >= today && d <= cutoffStr)
        .sort();
      if (futureDates.length === 0) continue;

      let frequency: BinCollection['frequency'] = 'unknown';
      if (futureDates.length >= 2) {
        const gap = Math.round(
          (new Date(futureDates[1]).getTime() - new Date(futureDates[0]).getTime()) / 86400000,
        );
        frequency = gap <= 8 ? 'weekly' : gap <= 16 ? 'fortnightly' : gap <= 35 ? 'monthly' : 'unknown';
      }

      for (const date of futureDates) out.push({ bin_type, date, colour, frequency });
    }
    return dedupeCollections(out);
  },
});

export { GSS_CODE as HACKNEY_GSS_CODE };
