/**
 * Torfaen County Borough Council bin day adapter.
 * GSS: W06000020
 *
 * iTouchVision iCollectionDay platform. See _itouchvision.ts for the
 * shared AES-256-CBC + P_PARAMETER flow.
 */

import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { itouchVisionAdapter } from './_itouchvision';

export const GSS_CODE = 'W06000020';

// Torfaen's "GREEN" + "PURPLE LIDDED BIN" + "RECYCLING & FOOD" idioms
// need a council-specific nudge before the default patterns.
const TORFAEN_EXTRAS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/^green$/i, 'garden'],
  [/purple/i, 'general'],
];

export const torfaenAdapter: BinAdapter = itouchVisionAdapter({
  gss_code: GSS_CODE,
  clientId: 80,
  councilId: 397,
  extraTypePatterns: TORFAEN_EXTRAS,
});

export { GSS_CODE as TORFAEN_GSS_CODE };
