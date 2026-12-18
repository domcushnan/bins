/**
 * Breckland Council bin day adapter.
 * GSS: E07000143
 *
 * Breckland's bin lookup calls a JSON-RPC endpoint on the council's own site,
 * which fronts its waste system:
 *
 *   POST https://www.breckland.gov.uk/apiserver/ajaxlibrary
 *     { jsonrpc: "2.0", method: "Breckland.Whitespace.JointWasteAPI.GetSiteIDsByPostcode",
 *       params: { postcode, environment: "live" } }
 *       → result: [{ uprn, number, name, address1, address2, town, postcode, … }]
 *     { method: "Breckland.Whitespace.JointWasteAPI.GetBinCollectionsByUprn",
 *       params: { uprn, environment: "live" } }
 *       → result: [{ collectiontype, nextcollection: "dd/mm/yyyy 00:00:00", … }]
 *
 * A property the waste system holds no rounds for comes back as
 * { success: false, response: { statusCode: 200, … } }, which we treat as empty.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, normalisePostcode, parseUkDate, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E07000143';
const ENDPOINT = 'https://www.breckland.gov.uk/apiserver/ajaxlibrary';
const METHOD_PREFIX = 'Breckland.Whitespace.JointWasteAPI.';
const TAG = 'Breckland';

export interface BrecklandSite {
  uprn?: string | number;
  number?: string;
  name?: string;
  prefix?: string;
  address1?: string;
  address2?: string;
  town?: string;
  postcode?: string;
}

export interface BrecklandCollectionRow {
  collectiontype?: string;
  nextcollection?: string;
}

interface RpcReply {
  result?: unknown;
  error?: { message?: string };
}

async function rpc(method: string, params: Record<string, string>, forAddresses = false): Promise<RpcReply> {
  const res = await safeFetch(ENDPOINT, {
    method: 'POST',
    tag: TAG,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ id: String(Date.now()), jsonrpc: '2.0', method: METHOD_PREFIX + method, params }),
  });
  const text = res ? await res.text() : null;
  if (forAddresses) assertNotBlocked(res, text, TAG);
  if (!res) throw new Error(`${TAG}: lookup did not answer`);
  if (!res.ok) throw new Error(`${TAG}: lookup HTTP ${res.status}`);
  let json: RpcReply;
  try {
    json = JSON.parse(text ?? '') as RpcReply;
  } catch {
    throw new Error(`${TAG}: unexpected lookup response`);
  }
  if (json.error) throw new Error(`${TAG}: lookup error`);
  return json;
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

export function brecklandAddresses(sites: BrecklandSite[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const s of sites) {
    const uprn = String(s.uprn ?? '').trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    const join = (...xs: unknown[]) => xs.map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
    const parts = [join(s.prefix, s.name), join(s.number, s.address1), join(s.address2), join(s.town)].filter(Boolean);
    if (!parts.length) continue;
    seen.add(uprn);
    out.push({ uprn, display: titleCase(parts.join(', ').replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/^(\d+[A-Za-z]?),\s*/, '$1 ')), postcode: s.postcode?.trim() || postcode });
  }
  return out;
}

function classify(text: string): { bin_type: BinCollection['bin_type']; label: string } {
  if (/food/i.test(text)) return { bin_type: 'food', label: 'Food waste' };
  if (/garden/i.test(text)) return { bin_type: 'garden', label: 'Garden waste' };
  if (/recycl/i.test(text)) return { bin_type: 'recycling', label: 'Recycling' };
  if (/refuse|rubbish|residual|general/i.test(text)) return { bin_type: 'general', label: 'Rubbish' };
  if (/glass/i.test(text)) return { bin_type: 'glass', label: 'Glass' };
  return { bin_type: 'other', label: text.trim() };
}

export function brecklandCollections(rows: BrecklandCollectionRow[], now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const r of rows) {
    const date = parseUkDate(String(r.nextcollection ?? '').split(' ')[0]);
    if (!date || date < today) continue;
    const { bin_type, label } = classify(String(r.collectiontype ?? ''));
    const key = `${date}|${bin_type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ bin_type, date, colour: 'unknown', frequency: 'unknown', notes: label || undefined });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const brecklandAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const reply = await rpc('GetSiteIDsByPostcode', { postcode, environment: 'live' }, true);
    if (reply.result === null || reply.result === undefined) return [];
    if (!Array.isArray(reply.result)) throw new Error(`${TAG}: unexpected address response`);
    return brecklandAddresses(reply.result as BrecklandSite[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const reply = await rpc('GetBinCollectionsByUprn', { uprn: address.uprn, environment: 'live' });
    const result = reply.result as unknown;
    if (Array.isArray(result)) return brecklandCollections(result as BrecklandCollectionRow[]);
    const r = result as { success?: boolean; response?: { statusCode?: number } } | null;
    if (r && r.success === false && r.response?.statusCode === 200) return [];
    throw new Error(`${TAG}: unexpected collection response`);
  },
};

export { GSS_CODE as BRECKLAND_GSS_CODE };
