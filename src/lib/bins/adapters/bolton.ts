/**
 * Bolton Metropolitan Borough Council bin day adapter.
 * GSS: E08000001
 *
 * Bolton uses the Verint eForms Cloud Services platform.
 *
 * Full 5-step flow (see verint-gm.ts for details):
 *   1. GET /api/citizen          → auth token
 *   2. GET /api/form/{name}      → auth token
 *   3. POST /api/widget?action=propertysearch&actionedby=ps_address
 *      Body: {name, data:{postcode}}
 *      → [{value: verintId, label: address}]
 *   4. POST /api/setobjectid?objecttype=property&objectid={verintId}&loaddata=true
 *      (no body) → profileData['property-UPRN'] = OS UPRN
 *   5. POST /api/custom?action=es_get_bin_collection_dates&actionedby=uprn_changed
 *      Body: {name, data:{uprn: osUprn, start_date: DD/MM/YYYY, end_date: DD/MM/YYYY}}
 *      → {data:{collection_dates: '<html>...'}}
 *
 * Live portal: https://bolton.portal.uk.empro.verintcloudservices.com/site/empro-bolton/request/es_bin_collection_dates
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  getVerintSession,
  verintSetObjectId,
  mapVerintAddresses,
  parseVerintHtml,
} from './_verint-gm';

export const GSS_CODE = 'E08000001';
const SUBDOMAIN = 'bolton';
const FORM_NAME = 'es_bin_collection_dates';
const ACTION = 'es_get_bin_collection_dates';
const BASE = `https://${SUBDOMAIN}.form.uk.empro.verintcloudservices.com`;

const ddmmyyyy = (d: Date) =>
  `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

// ── Address lookup ────────────────────────────────────────────────────────────

async function lookupAddresses(postcode: string): Promise<BinAddress[]> {
  const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');

  const session = await getVerintSession(SUBDOMAIN, FORM_NAME);
  if (!session) return [];

  try {
    const res = await fetch(
      `${BASE}/api/widget?action=propertysearch&actionedby=ps_address&loadform=true&access=citizen&locale=en`,
      {
        method: 'POST',
        headers: {
          'User-Agent': BROWSER_UA,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': session.auth,
          'Cookie': session.cookie,
        },
        body: JSON.stringify({
          name: FORM_NAME,
          data: { postcode: pc },
          email: '', caseid: '', xref: '', xref1: '', xref2: '',
        }),
      },
    );
    if (!res.ok) return [];
    const json = await res.json() as { data?: Array<{ value?: string; label?: string }> };
    return mapVerintAddresses(json.data ?? [], pc);
  } catch (err) {
    console.error('[BoltonAdapter] lookupAddresses error:', String(err));
    return [];
  }
}

// ── Collection dates ──────────────────────────────────────────────────────────

async function getCollections(address: BinAddress): Promise<BinCollection[]> {
  // address.uprn = Verint property ID (from lookupAddresses above)
  const session = await getVerintSession(SUBDOMAIN, FORM_NAME);
  if (!session) return [];

  // Step 1: re-run address widget to get a fresh auth token
  // (We need to get auth after step 2 so we can call setobjectid)
  // Simpler: do the address widget call with known uprn postcode using a dummy search
  // Actually we just need auth3 — use a fresh widget call with the address's postcode

  // We'll do a minimal widget call to get auth3
  let auth3 = session.auth;
  try {
    const widgetRes = await fetch(
      `${BASE}/api/widget?action=propertysearch&actionedby=ps_address&loadform=true&access=citizen&locale=en`,
      {
        method: 'POST',
        headers: {
          'User-Agent': BROWSER_UA, 'Content-Type': 'application/json',
          'Authorization': session.auth, 'Cookie': session.cookie,
        },
        body: JSON.stringify({
          name: FORM_NAME,
          data: { postcode: address.postcode },
          email: '', caseid: '', xref: '', xref1: '', xref2: '',
        }),
      },
    );
    auth3 = widgetRes.headers.get('authorization') ?? session.auth;
  } catch { /* use session.auth as fallback */ }

  // Step 2: setObjectID to resolve Verint ID → OS UPRN
  const obj = await verintSetObjectId(SUBDOMAIN, address.uprn, auth3, session.cookie);
  if (!obj) {
    console.warn('[BoltonAdapter] setObjectId failed for UPRN', address.uprn);
    return [];
  }

  const today = new Date();
  const endDate = new Date(today);
  endDate.setMonth(endDate.getMonth() + 3);

  // Step 3: collection dates custom action
  try {
    const res = await fetch(
      `${BASE}/api/custom?action=${ACTION}&actionedby=uprn_changed&loadform=true&access=citizen&locale=en`,
      {
        method: 'POST',
        headers: {
          'User-Agent': BROWSER_UA,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': obj.auth,
          'Cookie': session.cookie,
        },
        body: JSON.stringify({
          name: FORM_NAME,
          data: {
            uprn: obj.osUprn,
            start_date: ddmmyyyy(today),
            end_date: ddmmyyyy(endDate),
          },
          email: '', caseid: '', xref: '', xref1: '', xref2: '',
        }),
      },
    );
    if (!res.ok) {
      console.warn('[BoltonAdapter] collection action HTTP', res.status);
      return [];
    }
    const json = await res.json() as { data?: { collection_dates?: string } };
    const html = json.data?.collection_dates ?? '';
    if (!html) return [];

    const collections = parseVerintHtml(html);
    console.log(`[BoltonAdapter] ${collections.length} collections for ${address.display}`);
    return collections;
  } catch (err) {
    console.error('[BoltonAdapter] getCollections error:', String(err));
    return [];
  }
}

export const boltonAdapter: BinAdapter = { lookupAddresses, getCollections };
export { GSS_CODE as BOLTON_GSS_CODE };
