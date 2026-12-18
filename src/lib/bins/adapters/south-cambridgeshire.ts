/**
 * South Cambridgeshire District Council bin day adapter.
 * GSS: E07000012
 *
 * South Cambridgeshire and Cambridge City share one waste service (Greater
 * Cambridge Shared Waste) and one bin calendar, backed by a public Azure API
 * Management service that answers plain JSON requests:
 *
 *   1. GET /wastecalendar/address/search/?postCode={pc}
 *        → [{ id, houseNumber, street, town, postCode }]   (id is the UPRN)
 *   2. GET /wastecalendar/collection/search/{uprn}/?numberOfCollections=N
 *        → { collections: [{ date, roundTypes: ["DOMESTIC", "RECYCLE", ...] }], ... }
 *
 * The response shapes and round names are the same as Cambridge's, so the
 * row and schedule parsing is shared with the Cambridge adapter; only the
 * requests and error messages live here.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, redactUrl, safeFetch } from '../parsing';
import {
  parseCollections,
  rowsToAddresses,
  type CambridgeAddressRow,
  type CambridgeCollectionsResponse,
} from './cambridge';

const GSS_CODE = 'E07000012';
const API = 'https://servicelayer3c.azure-api.net/wastecalendar';
const NUMBER_OF_COLLECTIONS = 20;
const TAG = 'south-cambridgeshire';

async function fetchJson(url: string): Promise<{ status: number; body: unknown }> {
  const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
  if (!res) throw new Error(`South Cambridgeshire waste API unreachable (${redactUrl(url)})`);
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) as unknown };
  } catch {
    throw new Error(`South Cambridgeshire waste API HTTP ${res.status}, non-JSON body (${redactUrl(url)})`);
  }
}

export const southCambridgeshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const url = `${API}/address/search/?postCode=${encodeURIComponent(postcode.replace(/\s/g, ''))}`;
    const { status, body } = await fetchJson(url);
    // An unknown postcode comes back as HTTP 400 with an empty array.
    if (Array.isArray(body) && body.length === 0 && (status === 200 || status === 400)) return [];
    if (status !== 200) throw new Error(`South Cambridgeshire waste API HTTP ${status} (${redactUrl(url)})`);
    if (!Array.isArray(body)) throw new Error('South Cambridgeshire waste API: unexpected address response');
    return rowsToAddresses(body as CambridgeAddressRow[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('South Cambridgeshire waste API: invalid UPRN');
    const url = `${API}/collection/search/${uprn}/?numberOfCollections=${NUMBER_OF_COLLECTIONS}`;
    const { status, body } = await fetchJson(url);
    if (status !== 200) throw new Error(`South Cambridgeshire waste API HTTP ${status} (${redactUrl(url)})`);
    const data = body as CambridgeCollectionsResponse | null;
    if (!data || typeof data !== 'object' || !Array.isArray(data.collections)) {
      throw new Error('South Cambridgeshire waste API: unexpected collections response');
    }
    return parseCollections(data);
  },
};

export { GSS_CODE as SOUTH_CAMBRIDGESHIRE_GSS_CODE };
