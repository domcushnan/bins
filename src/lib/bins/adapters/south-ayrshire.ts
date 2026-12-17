/**
 * South Ayrshire (S12000028) — no usable public route, stubbed as planned.
 *
 * Checked December 2026:
 *   - south-ayrshire.gov.uk (bin-days page and its lookup form) sits behind
 *     a Cloudflare browser challenge (403 "Just a moment…" to non-browser
 *     clients). Not bypassed.
 *   - sac-bins.co.uk (the old SAC MyBins app backend):
 *       search.php?postcode=… still lists addresses (internal ids, not
 *       UPRNs), but calendar.php's embedded events stop in January 2021;
 *       get_calendar.php (the app's JSON calendar) never responds, even
 *       with no query string, so every lookup hung until timeout.
 *   - The current MyBins app has no documented or discoverable public API.
 *
 * The previous adapter returned a fake address (uprn = postcode) and then
 * hung on get_calendar.php. Returning no addresses is the honest answer
 * until a working source appears.
 */
import { plannedAdapter } from '../factories/planned';

export const GSS_CODE = 'S12000028';

export const southAyrshireAdapter = plannedAdapter(
  GSS_CODE,
  'Council lookup is Cloudflare-challenged; sac-bins.co.uk calendar API hangs and its data ends in 2021',
);
