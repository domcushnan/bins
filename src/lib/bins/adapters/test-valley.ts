/**
 * Test Valley Borough Council bin day adapter.
 * GSS: E07000093
 *
 * The council's "when are my bins collected" page redirects to its
 * iTouchVision iCollectionDay app (my.testvalley.gov.uk/icollectionday),
 * which talks to the shared iTouchVision API. The client and council ids
 * below come from that API's client-details call for the page's uuid.
 * See _itouchvision.ts for the encrypted address and collection-day calls.
 *
 * The platform returns the next and following date per bin; anything
 * before today (London time) is dropped.
 */

import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { itouchVisionAdapter } from './_itouchvision';

export const GSS_CODE = 'E07000093';

const TEST_VALLEY_EXTRAS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/household/i, 'general'],
  [/garden/i, 'garden'],
  [/food/i, 'food'],
];

/** Today's date in London as YYYY-MM-DD. */
export function londonToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export interface FutureOnlyOptions {
  /** Colour to use per bin type when the platform's colour code is not recognised. */
  colours?: Partial<Record<BinCollection['bin_type'], string>>;
}

function frequencyFromGap(dates: string[]): BinCollection['frequency'] {
  if (dates.length < 2) return 'unknown';
  const days = (Date.parse(dates[1]) - Date.parse(dates[0])) / 86_400_000;
  if (days >= 5 && days <= 9) return 'weekly';
  if (days >= 12 && days <= 17) return 'fortnightly';
  if (days >= 26 && days <= 36) return 'monthly';
  return 'unknown';
}

/**
 * Wrap an iTouchVision adapter: fill in council colours, work out each bin's
 * frequency from its two dates, drop past dates (London) and sort.
 */
export function withFutureOnly(adapter: BinAdapter, opts: FutureOnlyOptions = {}): BinAdapter {
  return {
    lookupAddresses: (postcode: string) => adapter.lookupAddresses(postcode),
    async getCollections(address) {
      const all = await adapter.getCollections(address);
      const datesByType = new Map<string, string[]>();
      for (const c of all) {
        const list = datesByType.get(c.bin_type) ?? [];
        if (!list.includes(c.date)) list.push(c.date);
        datesByType.set(c.bin_type, list);
      }
      const today = londonToday();
      return all
        .map(c => ({
          ...c,
          colour: c.colour === 'unknown' ? opts.colours?.[c.bin_type] ?? 'unknown' : c.colour,
          frequency: frequencyFromGap((datesByType.get(c.bin_type) ?? []).sort()),
        }))
        .filter(c => c.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
    },
  };
}

export const testValleyAdapter: BinAdapter = withFutureOnly(
  itouchVisionAdapter({
    gss_code: GSS_CODE,
    clientId: 94,
    councilId: 390,
    extraTypePatterns: TEST_VALLEY_EXTRAS,
  }),
  { colours: { general: 'black', recycling: 'brown', garden: 'green', food: 'grey' } },
);
