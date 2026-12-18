/**
 * Epsom and Ewell Borough Council bin day adapter.
 * GSS: E07000208
 *
 * The council's recycling and waste pages link to its iTouchVision
 * iCollectionDay app (iportal.itouchvision.com/icollectionday), which talks
 * to the shared iTouchVision API. The client and council ids below come from
 * that API's client-details call for the page's uuid. See _itouchvision.ts
 * for the encrypted address and collection-day calls.
 *
 * Each stream comes back with its next and following published date. Epsom
 * collects in pairs ("Recycling and Food", "Refuse and Glass", and the
 * communal "DMRFood" / "RefuseGlass" rounds), so those are typed by their
 * first stream. Past dates (London time) are dropped.
 */

import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { itouchVisionAdapter } from './_itouchvision';
import { withFutureOnly } from './test-valley';

export const GSS_CODE = 'E07000208';

const EPSOM_EXTRAS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/refuse/i, 'general'],
  [/recycl|\bdmr/i, 'recycling'],
  [/garden/i, 'garden'],
];

const base = itouchVisionAdapter({
    gss_code: GSS_CODE,
    clientId: 138,
    councilId: 140,
    extraTypePatterns: EPSOM_EXTRAS,
});

// https://www.epsom-ewell.gov.uk/christmas-and-new-year-collections-1
const moves: Record<string,string> = {
  '2026-12-21':'2026-12-19','2026-12-22':'2026-12-21','2026-12-23':'2026-12-22',
  '2026-12-24':'2026-12-23','2026-12-25':'2026-12-24','2027-01-01':'2027-01-02',
};

export function epsomDates(rows: BinCollection[]): BinCollection[] {
  return rows.filter(c=>c.bin_type!=='garden' || c.date<'2026-12-21' || c.date>='2027-01-04').map(c=>{
    if (c.dateSource) return c;
    // Several replacement dates are themselves normal dates. Require a
    // matching weekly pair before advancing an ambiguous collection.
    const paired=rows.some(other=>other.bin_type===c.bin_type && other.notes===c.notes &&
      Math.abs(Date.parse(other.date)-Date.parse(c.date))===7*86400000);
    if (moves[c.date] && (paired || c.date==='2026-12-25' || c.date==='2027-01-01')) {
      return {...c,date:moves[c.date],dateSource:'holiday'};
    }
    return {...c,dateSource:'council'};
  });
}

export const epsomAndEwellAdapter: BinAdapter = withFutureOnly({
  ...base,
  async getCollections(address) {
    return epsomDates(await base.getCollections(address));
  },
});

export { GSS_CODE as EPSOM_AND_EWELL_GSS_CODE };
