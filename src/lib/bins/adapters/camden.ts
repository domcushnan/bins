/**
 * London Borough of Camden bin day adapter.
 * GSS: E09000007
 *
 * Camden migrated from the old PHP environmentservices.camden.gov.uk site
 * (which 302-redirects to the new SPA) to a Next.js front-end backed by a
 * Veolia-operated REST API. The new origin is:
 *   https://recyclingandrubbishcollections.camden.gov.uk
 *
 * Two same-origin JSON endpoints power the user flow:
 *   1. POST /api/getPropertySearch
 *        body: { councilId: "27", searchQuery: "<postcode>" }
 *        resp: { message, statusCode, data: [{ id, name, postcode, uprn }] }
 *   2. POST /api/getCollectionDays
 *        body: { councilId: "27", pointId: "<id>", pointType: "PointAddress" }
 *        resp: { message, statusCode, propertyInfo, activeServices, relatedServices }
 *
 * activeServices[].serviceSchedules[] carries the dates as ISO8601 with offset
 * (e.g. "2026-05-25T06:00:00+01:00"); we keep the date part. coreStateName is
 * "Complete" for past collections — we filter those out and keep the
 * outstanding ones.
 *
 * No auth required (an empty `x-recaptcha-token` header is sent by the SPA
 * but the server doesn't enforce it).
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections, inferBinType, inferColour, inferFrequency } from '../parsing';

const GSS_CODE = 'E09000007';
const BASE_URL = 'https://recyclingandrubbishcollections.camden.gov.uk';
const COUNCIL_ID = '27';

// ── Endpoint response shapes ─────────────────────────────────────────────────

interface PropertySearchResponse {
  message?: string;
  statusCode?: number;
  data?: Array<{
    id: string;
    name: string;
    postcode: string;
    uprn?: string;
  }>;
}

interface ServiceSchedule {
  originalScheduledDate?: string;   // ISO with offset
  currentScheduledDate?: string;    // ISO with offset
  completedDate?: string | null;
  state?: string;
  coreStateName?: string;           // "Complete" | "Outstanding" | ...
}

interface ActiveService {
  serviceName?: string;
  serviceDescription?: string;
  scheduleDescription?: string;     // e.g. "Every Monday fortnightly and Every Friday fortnightly"
  serviceSchedules?: ServiceSchedule[];
}

interface CollectionDaysResponse {
  message?: string;
  statusCode?: number;
  propertyInfo?: { id?: string; name?: string; postCode?: string };
  activeServices?: ActiveService[];
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Camden's API returns dates with a TZ offset (BST/GMT). Slicing the first 10
 * chars gives the wall-clock date the household needs — no UTC conversion
 * involved, so we don't risk shifting Sunday-night collections back a day.
 */
function isoDate(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// ── Adapter ──────────────────────────────────────────────────────────────────

export const camdenAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => `${BASE_URL}/api/getPropertySearch`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ councilId: COUNCIL_ID, searchQuery: postcode }),
  }),
  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as PropertySearchResponse;
    if (!Array.isArray(data?.data)) return [];
    return data.data
      .filter(a => a && a.id)
      .map(a => ({
        // Camden's API uses an internal pointId distinct from the OS UPRN.
        // We store pointId as the BinAddress.uprn because that's what
        // getCollections is keyed on; the real UPRN goes into notes via display.
        uprn: String(a.id),
        display: (a.name || '').trim() || postcode,
        postcode: a.postcode || postcode,
      }));
  },

  collectionUrl: () => `${BASE_URL}/api/getCollectionDays`,
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      councilId: COUNCIL_ID,
      pointId: address.uprn,
      pointType: 'PointAddress',
    }),
  }),
  parseCollections: (json): BinCollection[] => {
    const data = json as CollectionDaysResponse;
    if (!Array.isArray(data?.activeServices)) return [];

    const out: BinCollection[] = [];
    for (const svc of data.activeServices) {
      const contextText = [
        svc.serviceName ?? '',
        svc.serviceDescription ?? '',
        svc.scheduleDescription ?? '',
      ].join(' ');

      const binType = inferBinType(contextText);
      const colour = inferColour(contextText);
      const frequency = inferFrequency(svc.scheduleDescription ?? svc.serviceDescription ?? '');

      const schedules = svc.serviceSchedules ?? [];
      for (const sched of schedules) {
        // Skip completed collections — the household wants upcoming ones.
        if (sched.coreStateName === 'Complete') continue;
        const iso = isoDate(sched.currentScheduledDate ?? sched.originalScheduledDate);
        if (!iso) continue;

        out.push({
          bin_type: binType,
          date: iso,
          colour,
          frequency,
          notes: svc.serviceName,
        });
      }
    }
    return dedupeCollections(out);
  },
});

export { GSS_CODE as CAMDEN_GSS_CODE };
