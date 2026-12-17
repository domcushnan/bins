/**
 * Cumberland Council bin day adapter.
 * GSS: E06000063
 *
 * The council site runs the LocalGov Drupal waste-collection module at
 * /bins-recycling-and-street-cleaning/waste-collections/bin-collection-schedule:
 *   GET {path}/find?postcode={pc} → address <select name="uprn">
 *   GET {path}/view/{uprn}        → schedule list (often redirects to the
 *                                    property's parent record first)
 *
 * The colour span reads "Refuse" or "Recycling" rather than a bin colour,
 * and bin colours differ across the former districts, so colour is only set
 * when the page names one.
 */

import type { BinAdapter } from './base';
import { localGovStrictAdapter } from './_localgov-strict';

export const CUMBERLAND_GSS_CODE = 'E06000063';

export const cumberlandAdapter: BinAdapter = localGovStrictAdapter({
  name: 'Cumberland',
  scheduleUrl:
    'https://www.cumberland.gov.uk/bins-recycling-and-street-cleaning/waste-collections/bin-collection-schedule',
});
