import type { BinAddress, BinCollection } from '../types';

export interface BinAdapter {
  externalOnly?: boolean;
  /**
   * Look up addresses for a given postcode.
   * Returns an empty array if no addresses are found.
   */
  lookupAddresses(postcode: string, detail?: string): Promise<BinAddress[]>

  /**
   * Get the collection schedule for a specific address.
   * Returns an empty array if the schedule cannot be retrieved.
   */
  getCollections(address: BinAddress): Promise<BinCollection[]>
}
