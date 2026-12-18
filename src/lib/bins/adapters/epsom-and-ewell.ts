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

export const epsomAndEwellAdapter: BinAdapter = withFutureOnly(
  itouchVisionAdapter({
    gss_code: GSS_CODE,
    clientId: 138,
    councilId: 140,
    extraTypePatterns: EPSOM_EXTRAS,
  }),
);

export { GSS_CODE as EPSOM_AND_EWELL_GSS_CODE };
