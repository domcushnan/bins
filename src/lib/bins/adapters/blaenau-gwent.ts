/**
 * Blaenau Gwent County Borough Council bin day adapter.
 * GSS: W06000019
 *
 * iTouchVision iCollectionDay platform. See _itouchvision.ts for the
 * shared AES-256-CBC + P_PARAMETER flow.
 */

import type { BinAdapter } from './base';
import { itouchVisionAdapter } from './_itouchvision';

export const GSS_CODE = 'W06000019';

export const blaenauGwentAdapter: BinAdapter = itouchVisionAdapter({
  gss_code: GSS_CODE,
  clientId: 106,
  councilId: 35,
});

export { GSS_CODE as BLAENAU_GWENT_GSS_CODE };
