import { binsDb } from './db';
import type { BinCouncil } from './types';

/**
 * Columns safe to show publicly. `adapter_config` and `base_url` are scraper
 * internals and are deliberately left out of the public status page and API.
 */
export const PUBLIC_COUNCIL_COLUMNS =
  'gss_code,name,country,adapter_type,active,last_scraped,last_success,scrape_status,notes';

export type PublicCouncil = Pick<
  BinCouncil,
  'gss_code' | 'name' | 'country' | 'adapter_type' | 'active' | 'last_scraped' | 'last_success' | 'scrape_status' | 'notes'
>;

export interface CouncilStatus {
  councils: PublicCouncil[]
  stats: {
    total: number
    active: number
    live: number
    stale: number
    error: number
    planned: number
  }
}

/** Reads council status straight from the database (no HTTP round-trip). */
export async function getCouncilStatus(): Promise<CouncilStatus> {
  const { data, error } = await binsDb
    .from('bin_councils')
    .select(PUBLIC_COUNCIL_COLUMNS)
    .order('country', { ascending: true })
    .order('scrape_status', { ascending: true })
    .order('name', { ascending: true });

  if (error) throw new Error(`bin_councils read failed: ${error.message}`);

  const councils = (data ?? []) as unknown as PublicCouncil[];
  const count = (s: PublicCouncil['scrape_status']) => councils.filter(c => c.scrape_status === s).length;
  return {
    councils,
    stats: {
      total: councils.length,
      active: councils.filter(c => c.active).length,
      live: count('live'),
      stale: count('stale'),
      error: count('error'),
      planned: count('planned'),
    },
  };
}
