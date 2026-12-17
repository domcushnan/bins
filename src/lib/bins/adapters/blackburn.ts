/**
 * Blackburn with Darwen Borough Council bin day adapter.
 * GSS: E06000008
 *
 * LocalGov Drupal waste-collection module at /waste-collection-schedule:
 *   GET {path}/find?postcode={pc} → address <select name="uprn">
 *   GET {path}/view/{uprn}        → schedule list; each day names the stream
 *                                    ("General waste", "Paper and cardboard",
 *                                    "Glass, metals and plastics") and carries
 *                                    a colour label ("burgundy", "blue", "grey").
 */

import type { BinAdapter } from './base';
import { localGovStrictAdapter } from './_localgov-strict';

export const BLACKBURN_GSS_CODE = 'E06000008';

export const blackburnAdapter: BinAdapter = localGovStrictAdapter({
  name: 'Blackburn with Darwen',
  scheduleUrl: 'https://blackburn.gov.uk/waste-collection-schedule',
});
