import { firmstepPicker } from './_firmstep-picker';
/**
 * London Borough of Hounslow bin day adapter.
 * GSS: E09000018
 *
 * Firmstep AchieveService on my.hounslow.gov.uk — but with a TWO-stage
 * apibroker call: first to get a Bartec token, then to get collections.
 *
 * The shared _firmstep session covers the first auth-session GET; the
 * subsequent two POSTs are stitched via a custom fetcher passed to
 * sessionFlowAdapter (so the factory still owns the address+collection
 * envelope but the bartec-token step happens inside parseCollections via
 * a nested fetch).
 *
 * Hybrid: placeholder UX for lookupAddresses; sessionFlowAdapter for
 * getCollections.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { inferBinType, inferColour, dedupeCollections } from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupUrl,
  firmstepLookupHeaders,
  firmstepRowsData,
  type FirmstepSession,
} from './_firmstep';

export const HOUNSLOW_GSS_CODE = 'E09000018';

const BASE_URL = 'https://my.hounslow.gov.uk';
const SERVICE_NAME = 'Waste_and_recycling_collections';
const ID_TOKEN = '655f4290810cf';
const ID_COLLECT = '659eb39b66d5a';

interface JobRecord {
  jobType: string;
  jobDate: string;
}

/**
 * Fetch the bartec token via apibroker, given an existing Firmstep session.
 * Returns null on failure.
 */
async function fetchBartecToken(session: FirmstepSession): Promise<string | null> {
  const url = firmstepLookupUrl(BASE_URL, ID_TOKEN, session);
  const res = await fetch(url, {
    method: 'POST',
    headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
    body: JSON.stringify({}),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const text = await res.text().catch(() => '');
  const rows = firmstepRowsData(text);
  const token = rows['0']?.['bartecToken'];
  return typeof token === 'string' ? token : null;
}

const sessionImpl = sessionFlowAdapter<FirmstepSession>({
  gss_code: HOUNSLOW_GSS_CODE,
  acquireSession: () => acquireFirmstepSession(BASE_URL, SERVICE_NAME),

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  // Step 2 of the flow: collections call. We need the bartec token first,
  // so fetch it here and stash on a parameter — the response goes into
  // parseCollections.
  //
  // sessionFlowAdapter calls fetcher(url, init) once, so we use a custom
  // fetcher per-call: when we know we're in the collection call, we first
  // grab the bartec token, then POST collections.
  fetcher: async (url, init) => {
    return fetch(url, init);
  },
  collectionUrl: (_address, session) => firmstepLookupUrl(BASE_URL, ID_COLLECT, session),
  collectionRequestInit: (address, session) => {
    // The body needs the bartec token. We can't do an async fetch inside this
    // synchronous callback — so we use a sentinel value and patch the body
    // inside parseCollections… no, that's too convoluted.
    //
    // Instead: pre-flight the token using a sync-blocking promise pattern
    // isn't possible. Better: skip the factory for the actual POST and do
    // both calls in parseCollections by passing through a wrapper.
    //
    // Compromise: do a 7-day cached token via globalThis. Avoids races within
    // a single call but the token is short-lived so OK.
    return {
      method: 'POST',
      headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
      body: JSON.stringify({
        formValues: {
          'Your address': {
            searchUPRN: { value: address.uprn },
            // bartecToken filled in by post-flight retry below
          },
        },
      }),
    };
  },

  parseCollections: async (text, address, session) => {
    // If the first response didn't include jobsJSON (bartec token missing),
    // grab the token and retry.
    let rows = firmstepRowsData(text);
    let jobsRaw = rows['0']?.['jobsJSON'];

    if (!jobsRaw) {
      const token = await fetchBartecToken(session);
      if (!token) return [];

      const fromDate = new Date().toISOString().slice(0, 10);
      const toDate = new Date(Date.now() + 56 * 86400000).toISOString().slice(0, 10);

      const res = await fetch(firmstepLookupUrl(BASE_URL, ID_COLLECT, session), {
        method: 'POST',
        headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
        body: JSON.stringify({
          formValues: {
            'Your address': {
              searchUPRN: { value: address.uprn },
              bartecToken: { value: token },
              searchFromDate: { value: fromDate },
              searchToDate: { value: toDate },
            },
          },
        }),
      }).catch(() => null);
      if (!res || !res.ok) return [];
      rows = firmstepRowsData(await res.text().catch(() => ''));
      jobsRaw = rows['0']?.['jobsJSON'];
      if (!jobsRaw) return [];
    }

    let jobs: JobRecord[];
    try {
      jobs = typeof jobsRaw === 'string'
        ? (JSON.parse(jobsRaw) as JobRecord[])
        : (jobsRaw as JobRecord[]);
    } catch {
      return [];
    }
    if (!Array.isArray(jobs)) return [];

    const today = new Date().toISOString().slice(0, 10);
    const byType = new Map<string, string[]>();
    for (const job of jobs) {
      const iso = job.jobDate?.slice(0, 10);
      if (!iso || iso < today) continue;
      if (!byType.has(job.jobType)) byType.set(job.jobType, []);
      byType.get(job.jobType)!.push(iso);
    }

    const out: BinCollection[] = [];
    for (const [jobType, dates] of byType) {
      dates.sort();
      let frequency: BinCollection['frequency'] = 'unknown';
      if (dates.length >= 2) {
        const gap = Math.round(
          (new Date(dates[1]).getTime() - new Date(dates[0]).getTime()) / 86400000,
        );
        frequency =
          gap <= 8 ? 'weekly' :
          gap <= 16 ? 'fortnightly' :
          gap <= 35 ? 'monthly' : 'unknown';
      }
      for (const date of dates) {
        out.push({
          bin_type: inferBinType(jobType),
          date,
          colour: inferColour(jobType),
          frequency,
          notes: jobType,
        });
      }
    }
    return hounslowServices(out);
  },

  dedupe: false,
});

export const hounslowAdapter: BinAdapter = {
  lookupAddresses(postcode:string):Promise<BinAddress[]>{
    return firmstepPicker(BASE_URL+'/service/'+SERVICE_NAME,postcode,'#selectedAddress','#searchPostcode');
  },
  getCollections: sessionImpl.getCollections,
};

// https://www.hounslow.gov.uk/collection_days
export function hounslowServices(rows:BinCollection[]){
  return dedupeCollections(rows.filter(r=>r.notes?.trim().toLowerCase()!=='unknown').map(r=>{
    if(r.notes==='RecyclingGreen') return {...r,bin_type:'glass' as const,colour:'green',notes:'Glass bottles and jars'};
    if(r.notes==='RecyclingRed') return {...r,bin_type:'recycling' as const,colour:'red',notes:'Plastics and metal cans'};
    return r;
  }));
}
