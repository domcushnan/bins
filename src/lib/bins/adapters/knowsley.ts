/**
 * Knowsley Metropolitan Borough Council bin day adapter.
 * GSS: E08000011
 *
 * Live bin lookup is on a Mendix/Netcall platform that needs Puppeteer
 * with a full address string; legacy secured.knowsley.gov.uk endpoint
 * is defunct. Wired via placeholderUxAdapter — surfaces a UPRN prompt
 * per postcode and returns no collections.
 */

import { placeholderUxAdapter } from '../factories/placeholder-ux';

export const KNOWSLEY_GSS_CODE = 'E08000011';

export const knowsleyAdapter = placeholderUxAdapter({
  gss_code: KNOWSLEY_GSS_CODE,
  displayHint: (pc) => `${pc} — enter your UPRN (find at https://uprn.uk)`,
});
