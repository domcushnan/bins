/**
 * Placeholder factory for councils where we know the GSS code but haven't
 * yet implemented a working adapter. Returns empty arrays so the dispatch
 * still reports "supported: false" gracefully via the registry/db.
 *
 * Use this for all `scrape_status: 'planned'` councils so they share one
 * implementation instead of 30 hand-written stubs.
 */

import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';

export function plannedAdapter(gss_code: string, note?: string): BinAdapter {
  return {
    externalOnly: true,
    async lookupAddresses(_postcode: string): Promise<BinAddress[]> {
      if (note) console.warn(`[plannedAdapter:${gss_code}] not yet implemented — ${note}`);
      return [];
    },
    async getCollections(_address: BinAddress): Promise<BinCollection[]> {
      return [];
    },
  };
}
