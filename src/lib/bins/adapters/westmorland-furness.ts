/**
 * Westmorland and Furness Council bin day adapter.
 * GSS: E06000064
 *
 * LocalGov Drupal waste-collection module at
 * /bins-recycling-and-street-cleaning/waste-collection-schedule:
 *   GET {path}/find?postcode={pc} → address <select name="uprn">
 *   GET {path}/view/{uprn}        → schedule list ("General Waste",
 *                                    "Recyclable waste", ...)
 *
 * The page lists the whole month, including days already gone; the shared
 * parser drops those. The colour span is empty here, and bin colours differ
 * across the former districts, so colour stays "unknown".
 */

import type { BinAdapter } from './base';
import { localGovStrictAdapter } from './_localgov-strict';

export const WESTMORLAND_FURNESS_GSS_CODE = 'E06000064';

export const westmorlandFurnessAdapter: BinAdapter = localGovStrictAdapter({
  name: 'Westmorland and Furness',
  scheduleUrl:
    'https://www.westmorlandandfurness.gov.uk/bins-recycling-and-street-cleaning/waste-collection-schedule',
});
