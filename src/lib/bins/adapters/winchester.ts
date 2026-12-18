/**
 * Winchester City Council bin day adapter.
 * GSS: E07000094
 *
 * winchester.gov.uk/bin-calendar redirects to the council's iTouchVision
 * iCollectionDay app (my.winchester.gov.uk/icollectionday), backed by the
 * shared iTouchVision API. The client and council ids below come from that
 * API's client-details call for the page's uuid. See _itouchvision.ts for
 * the encrypted address and collection-day calls; past dates are dropped.
 */

import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { itouchVisionAdapter } from './_itouchvision';
import { withFutureOnly } from './test-valley';

export const GSS_CODE = 'E07000094';

const WINCHESTER_EXTRAS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/general/i, 'general'],
  [/garden/i, 'garden'],
  [/food/i, 'food'],
  [/glass/i, 'glass'],
];

export const winchesterAdapter: BinAdapter = withFutureOnly(
  itouchVisionAdapter({
    gss_code: GSS_CODE,
    clientId: 43,
    councilId: 433,
    extraTypePatterns: WINCHESTER_EXTRAS,
  }),
  { colours: { general: 'black', recycling: 'green', garden: 'brown', food: 'grey', glass: 'grey' } },
);
