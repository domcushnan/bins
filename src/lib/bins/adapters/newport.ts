/**
 * Newport City Council (Casnewydd) bin day adapter.
 * GSS: W06000022
 *
 * iTouchVision iCollectionDay platform. See _itouchvision.ts for the
 * AES-256-CBC + P_PARAMETER auth flow shared across all 3 UK councils
 * on this platform (newport, blaenau-gwent, torfaen).
 */

import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { itouchVisionAdapter } from './_itouchvision';

export const NEWPORT_GSS_CODE = 'W06000022';

// Newport general waste is ~3-weekly so we tag it general; the platform's
// followingDay arithmetic will report monthly (closest enum) in practice.
const NEWPORT_EXTRAS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/household|purple/i, 'general'],
];

export const newportAdapter: BinAdapter = itouchVisionAdapter({
  gss_code: NEWPORT_GSS_CODE,
  clientId: 130,
  councilId: 260,
  extraTypePatterns: NEWPORT_EXTRAS,
});

export { NEWPORT_GSS_CODE as GSS_CODE };
