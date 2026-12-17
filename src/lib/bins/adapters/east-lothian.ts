/**
 * East Lothian Council bin adapter.
 * GSS: S12000010
 *
 * LocalGov Drupal waste-collection module, now served from the main council
 * site (the old collectiondates.eastlothian.gov.uk host 301s to a landing
 * page). Both steps are plain GETs, no session needed:
 *   1. /waste-collection-schedule/find?postcode={pc}  → <select name="uprn">
 *   2. /waste-collection-schedule/view/{uprn}         → schedule list
 */

import type { BinCollection } from '../types';
import { localGovWasteAdapter } from '../factories/localgov-waste';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/non.recycl|general|residual|refuse|landfill/i, 'general'],
  [/food\s+waste\s+and\s+recycl/i, 'recycling'],
  [/food\s+waste/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/non.recycl|general|refuse/i, 'grey'],
  [/food.*recycl|recycl.*food/i, 'blue'],
  [/food/i, 'green'],
  [/recycl/i, 'blue'],
  [/garden/i, 'brown'],
  [/glass/i, 'green'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

export const eastLothianAdapter = localGovWasteAdapter({
  gss_code: 'S12000010',
  scheduleUrl: 'https://www.eastlothian.gov.uk/waste-collection-schedule',
  inferBinType,
  inferColour: (typeText, badgeText) => {
    // Badge reads e.g. "Green bin" (non-recyclable) or "Recycling".
    const b = badgeText.match(/\b(green|blue|brown|grey|gray|black|purple)\b/i);
    return b ? b[1].toLowerCase().replace('gray', 'grey') : inferColour(typeText);
  },
  frequency: 'weekly',
});

export const EAST_LOTHIAN_GSS_CODE = 'S12000010';
