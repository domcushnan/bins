/**
 * Placeholder-UX factory.
 *
 * For councils that publish no postcode→UPRN lookup AND no per-address
 * collection API. The UI flow is: surface one helpful placeholder address
 * per postcode (with a hint pointing to uprn.uk or similar), and return
 * an empty collections array.
 *
 * Used when neither half of the adapter can do real work, but we still
 * want to give the user a useful prompt rather than a blank screen.
 */

import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';

export interface PlaceholderUxAdapterConfig {
  gss_code: string;
  /** Builds the placeholder display text from the normalised postcode. */
  displayHint: (postcode: string) => string;
}

export function placeholderUxAdapter(config: PlaceholderUxAdapterConfig): BinAdapter {
  return {
    externalOnly: true,
    async lookupAddresses(postcode: string): Promise<BinAddress[]> {
      const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
      return [{ uprn: '', display: config.displayHint(pc), postcode: pc }];
    },
    async getCollections(_address: BinAddress): Promise<BinCollection[]> {
      return [];
    },
  };
}
