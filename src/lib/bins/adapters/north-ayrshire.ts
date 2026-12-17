/**
 * North Ayrshire (S12000021) — no public address-search API.
 *
 * The ArcGIS collections endpoint at maps.north-ayrshire.gov.uk works
 * given a UPRN, but there is no public postcode→UPRN endpoint. The
 * previous adapter's lookupAddresses returned [] (not even a placeholder
 * with a UPRN-finder hint), so the UI flow could never reach
 * getCollections.
 *
 * Stub as planned. If a manual-UPRN flow is added later, revive the
 * ArcGIS parsing from git history.
 */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'S12000021';
export const northAyrshireAdapter = plannedAdapter(
  GSS_CODE,
  'No postcode→UPRN endpoint; ArcGIS collections work by UPRN only',
);
export { GSS_CODE as NORTH_AYRSHIRE_GSS_CODE };
