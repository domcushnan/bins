/**
 * Stockton-on-Tees Borough Council bin day adapter.
 * GSS: E06000004
 *
 * Live lookup at stockton.gov.uk/bin-collection-days requires a house
 * number + postcode against a browser-only form. No server-accessible
 * API. Wired via placeholderUxAdapter — surfaces a council-page hint
 * per postcode and returns no collections.
 */

import { placeholderUxAdapter } from '../factories/placeholder-ux';

export const GSS_CODE = 'E06000004';

export const stocktonAdapter = placeholderUxAdapter({
  gss_code: GSS_CODE,
  displayHint: (pc) =>
    `${pc} — Stockton-on-Tees bin lookup is currently unavailable. ` +
    `Please visit stockton.gov.uk/bin-collection-days`,
});

export { GSS_CODE as STOCKTON_GSS_CODE };
