/**
 * West Dunbartonshire (S12000039) — no public postcode→UPRN endpoint.
 *
 * The collection-by-UPRN page works (server-rendered ASP.NET/Umbraco),
 * but with no address search and no placeholder hint, the UI flow
 * never reaches getCollections. Stub for clean UX; revive HTML parse
 * from git history if a manual-UPRN admin flow is added later.
 */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'S12000039';
export const westDunbartonshireAdapter = plannedAdapter(
  GSS_CODE,
  'No postcode→UPRN endpoint; UPRN-only HTML scrape works in isolation',
);
export { GSS_CODE as WEST_DUNBARTONSHIRE_GSS_CODE };
