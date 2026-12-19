import { binsDb } from '@/lib/bins/db';
import type { BinAddress } from '@/lib/bins/types';

// A postcode's address list rarely changes, so keep it for about a week.
export const ADDRESS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function normalisePostcode(postcode: string): string {
  return postcode.trim().replace(/\s+/g, ' ').toUpperCase();
}

function isAddressList(value: unknown): value is BinAddress[] {
  return (
    Array.isArray(value) &&
    value.every(
      (a) =>
        a &&
        typeof a === 'object' &&
        typeof (a as BinAddress).uprn === 'string' &&
        typeof (a as BinAddress).display === 'string' &&
        typeof (a as BinAddress).postcode === 'string',
    )
  );
}

// Returns a fresh cached list for this postcode and council, or null.
// Cache problems never break a lookup: they are logged and treated as a miss.
export async function readCachedAddresses(
  postcode: string,
  gssCode: string,
  now: Date = new Date(),
): Promise<BinAddress[] | null> {
  try {
    const { data, error } = await binsDb
      .from('bin_address_cache')
      .select('gss_code, addresses, expires_at')
      .eq('postcode', normalisePostcode(postcode))
      .maybeSingle();
    if (error) {
      console.warn('[bins/address-cache] read failed:', error.message);
      return null;
    }
    if (!data) return null;
    const row = data as { gss_code: string; addresses: unknown; expires_at: string };
    if (row.gss_code !== gssCode) return null;
    if (new Date(row.expires_at).getTime() <= now.getTime()) return null;
    if (!isAddressList(row.addresses) || row.addresses.length === 0) return null;
    // Older Rotherham lists omitted Address2 and showed identical choices.
    if (gssCode === 'E08000018' && new Set(row.addresses.map(a => a.display)).size !== row.addresses.length) return null;
    return row.addresses;
  } catch (err) {
    console.warn('[bins/address-cache] read threw:', err);
    return null;
  }
}

// Stores a non-empty list. Empty lists are not cached, so a council outage
// that returns nothing is retried on the next lookup.
export async function writeCachedAddresses(
  postcode: string,
  gssCode: string,
  addresses: BinAddress[],
  now: Date = new Date(),
): Promise<void> {
  if (addresses.length === 0) return;
  try {
    const { error } = await binsDb.from('bin_address_cache').upsert(
      {
        postcode: normalisePostcode(postcode),
        gss_code: gssCode,
        addresses,
        fetched_at: now.toISOString(),
        expires_at: new Date(now.getTime() + ADDRESS_CACHE_TTL_MS).toISOString(),
      },
      { onConflict: 'postcode' },
    );
    if (error) console.warn('[bins/address-cache] write failed:', error.message);
  } catch (err) {
    console.warn('[bins/address-cache] write threw:', err);
  }
}
