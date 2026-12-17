/**
 * Wirral Metropolitan Borough Council bin day adapter.
 * GSS: E08000015
 *
 * The old ASP.NET WebForms calendar at ww3.wirral.gov.uk/bincal/ now returns
 * HTTP 500. The council moved to the LocalGov Drupal waste-collection module
 * at https://www.wirral.gov.uk/bins-and-recycling/bin-collection-dates
 * (plain GETs: /find?postcode= then /view/{uprn}). Some properties in a
 * postcode (non-domestic) have no schedule and return an empty list.
 *
 * Type text looks like "Green non-recyclable", "Grey recycling",
 * "Grey food waste"; the colour badge reads "Green", "Grey", "Small grey".
 */

import type { BinCollection } from '../types';
import type { BinAdapter } from './base';
import { localGovWasteAdapter } from '../factories/localgov-waste';

export const WIRRAL_GSS_CODE = 'E08000015';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/non.recycl|general|refuse|rubbish|residual/i, 'general'],
  [/food/i, 'food'],
  [/garden|brown/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl|paper|card/i, 'recycling'],
  [/clinical|medical/i, 'clinical'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

export const wirralAdapter: BinAdapter = localGovWasteAdapter({
  gss_code: WIRRAL_GSS_CODE,
  scheduleUrl: 'https://www.wirral.gov.uk/bins-and-recycling/bin-collection-dates',
  inferBinType,
  frequency: 'fortnightly',
});
