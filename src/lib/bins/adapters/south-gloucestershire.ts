/**
 * South Gloucestershire (E06000025) — IP-blocked address lookup.
 *
 * The collection-by-UPRN API at api.southglos.gov.uk works without
 * restriction, but the address-search endpoint at
 * webapps.southglos.gov.uk is IP-restricted (403 from server-side).
 * Without addresses the UI flow can never reach getCollections, so
 * stubbing as planned. If a manual UPRN-input flow is added later,
 * revive the OData parsing from git history (commit 172bb7c).
 */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E06000025';
export const southGloucestershireAdapter = plannedAdapter(
  GSS_CODE,
  'Address search IP-blocked (403); collections API works by UPRN only',
);
export { GSS_CODE as SOUTH_GLOUCESTERSHIRE_GSS_CODE };
