/**
 * London Borough of Lambeth bin day adapter.
 * GSS: E09000022
 *
 * Whitespace waste-management platform with multi-step POSTs to
 * wasteservice.lambeth.gov.uk:
 *
 *   Address: POST /LLPG/addressSearch {postcode}; if empty, retry with
 *            ignorePostal:true. Async parseAddresses chains the retry.
 *   Collection: POST /WhitespaceComms/GetParentUPRN → numeric parent uprn
 *               then POST /WhitespaceComms/GetServicesByUprn with the
 *               parent (richer NextCollectionDate data), falling back to
 *               the original uprn if the parent gave no SiteServices.
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E09000022';
const BASE_URL = 'https://wasteservice.lambeth.gov.uk';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface LLPGResult {
  UPRN: string;
  SAO_TEXT: string;
  PAO_START_NUMBER: string;
  PAO_TEXT: string;
  STREET: string;
  POSTCODE: string;
}

interface LLPGResponse {
  payload?: { success?: boolean; results?: LLPGResult[] };
}

interface ParentUPRNResponse { success?: boolean; parent?: number | null }

interface SiteService {
  ServiceDescription: string;
  Container: { DisplayPhrase: string } | null;
  NextCollectionDate: string;
  Rounds: Array<{ RoundRoundAreaServiceScheduleID: number }>;
}

interface SiteSchedule {
  RoundRoundAreaServiceScheduleID: number;
  ScheduleDescription: string;
}

interface ServicesResponse {
  SiteServices?: SiteService[];
  SiteSchedules?: SiteSchedule[];
  Success?: boolean;
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical/i, 'clinical'],
  [/refuse|rubbish|domestic\s+waste|residual/i, 'general'],
];

const WASTE_SERVICE_RE =
  /^(domestic|communal)\s+(refuse|recycl|food|garden|glass|clinical)/i;

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black\s+bin|refuse|rubbish/i, 'black'],
  [/green\s+bin|recycl/i, 'green'],
  [/brown\s+bin|food/i, 'brown'],
  [/blue/i, 'blue'],
  [/glass/i, 'clear'],
  [/purple/i, 'purple'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(containerPhrase: string, serviceDesc: string): string {
  const text = `${containerPhrase} ${serviceDesc}`;
  for (const [re, c] of COLOUR_MAP) if (re.test(text)) return c;
  return 'unknown';
}

function parseLambethDate(raw: string): string | null {
  const m = raw.match(/^(\d{1,2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1].padStart(2, '0')}` : null;
}

function inferFrequency(desc: string): BinCollection['frequency'] {
  const d = desc.toLowerCase();
  if (/every\s+other\s+month|every\s+[23456]\s+weeks|fortnight/i.test(d)) return 'fortnightly';
  if (/monthly|every\s+month|every\s+4\s+weeks/i.test(d)) return 'monthly';
  if (/weekly|every\s+week/i.test(d)) return 'weekly';
  if (/week\s+[a-z]/i.test(d) || /week\b/i.test(d)) return 'weekly';
  return 'unknown';
}

const POST_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent': BROWSER_UA,
  'Referer': `${BASE_URL}/myaddress-whitespace`,
  'Accept': 'application/json',
};

async function postJson<T>(path: string, body: unknown): Promise<T | null> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: POST_HEADERS,
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  try { return (await res.json()) as T; } catch { return null; }
}

function mapResults(results: LLPGResult[], postcode: string): BinAddress[] {
  return results.map(r => {
    const sao = r.SAO_TEXT?.trim() ?? '';
    const num = r.PAO_START_NUMBER?.trim() ?? '';
    const pao = r.PAO_TEXT?.trim() ?? '';
    const street = r.STREET?.trim() ?? '';
    const display = [sao, num || pao, street].filter(Boolean)
      .join(' ').replace(/\s+/g, ' ').trim() || postcode;
    return {
      uprn: String(r.UPRN),
      display,
      postcode: r.POSTCODE?.trim() || postcode,
    };
  });
}

function extractCollections(data: ServicesResponse): BinCollection[] {
  const scheduleMap = new Map<number, SiteSchedule>();
  for (const s of data.SiteSchedules ?? []) {
    scheduleMap.set(s.RoundRoundAreaServiceScheduleID, s);
  }

  const collections: BinCollection[] = [];
  const today = new Date().toISOString().slice(0, 10);

  for (const svc of data.SiteServices ?? []) {
    const desc = svc.ServiceDescription ?? '';
    if (!WASTE_SERVICE_RE.test(desc)) continue;

    const containerPhrase = svc.Container?.DisplayPhrase ?? '';
    const bin_type = inferBinType(desc);
    const colour = inferColour(containerPhrase, desc);

    const nextIso = svc.NextCollectionDate?.trim()
      ? parseLambethDate(svc.NextCollectionDate.trim())
      : null;
    if (nextIso && nextIso < today) continue;
    if (!nextIso) continue;

    let frequency: BinCollection['frequency'] = 'weekly';
    let schedDesc = '';
    for (const round of svc.Rounds ?? []) {
      const sched = scheduleMap.get(round.RoundRoundAreaServiceScheduleID);
      if (sched) {
        schedDesc = sched.ScheduleDescription;
        frequency = inferFrequency(schedDesc);
        break;
      }
    }

    collections.push({
      bin_type,
      date: nextIso,
      colour,
      frequency,
      notes: schedDesc || undefined,
    });
  }

  return dedupeCollections(collections);
}

export const lambethAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => `${BASE_URL}/LLPG/addressSearch`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: POST_HEADERS,
    body: JSON.stringify({
      number: '',
      postcode,
      street: '',
      name: '',
      ignorePostal: false,
    }),
  }),
  parseAddresses: async (json, postcode): Promise<BinAddress[]> => {
    const data = json as LLPGResponse;
    if (data?.payload?.success && data.payload.results?.length) {
      return mapResults(data.payload.results, postcode);
    }
    // Retry with ignorePostal:true.
    const data2 = await postJson<LLPGResponse>('/LLPG/addressSearch', {
      number: '', postcode, street: '', name: '', ignorePostal: true,
    });
    if (!data2?.payload?.success || !data2.payload.results?.length) return [];
    return mapResults(data2.payload.results, postcode);
  },

  collectionUrl: () => `${BASE_URL}/WhitespaceComms/GetParentUPRN`,
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: POST_HEADERS,
    body: JSON.stringify({ uprn: address.uprn }),
  }),
  parseCollections: async (json, address): Promise<BinCollection[]> => {
    const parentResp = json as ParentUPRNResponse;
    const effectiveUprn =
      parentResp?.success && parentResp.parent
        ? String(parentResp.parent)
        : address.uprn;

    const data = await postJson<ServicesResponse>(
      '/WhitespaceComms/GetServicesByUprn',
      { uprn: effectiveUprn, includeEventTypes: false, includeFlags: true },
    );

    if (data?.Success && data.SiteServices) {
      return extractCollections(data);
    }

    // Fallback to original uprn if the parent lookup returned no services.
    if (effectiveUprn !== address.uprn) {
      const data2 = await postJson<ServicesResponse>(
        '/WhitespaceComms/GetServicesByUprn',
        { uprn: address.uprn, includeEventTypes: false, includeFlags: true },
      );
      if (data2?.Success && data2.SiteServices) {
        return extractCollections(data2);
      }
    }
    return [];
  },
});

export { GSS_CODE as LAMBETH_GSS_CODE };
