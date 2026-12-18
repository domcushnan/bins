import type { BinAddress, BinCollection, CollectionWindow } from '../types';

export interface BinAdapter {
  /** Validate the selection against fresh public options and read its dates
   * in the same browser session. Null means the option wasn't offered. */
  lookupSelection?(postcode:string, uprn:string):Promise<{address:string, collections:BinCollection[], collectionWindows?:CollectionWindow[]}|null>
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
