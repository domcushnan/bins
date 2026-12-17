/**
 * City of Edinburgh Council (S12000036) — Jadu directory + spatial; never succeeded in prod.
 *
 * Edinburgh uses a Jadu CMS street directory with no UPRN or postcode lookup.
 * Address resolution depends on postcodes.io admin_ward + A-to-Z pagination
 * across 100+ pages; collection lookup parses fragmented per-record pages
 * with either specific DD/MM/YYYY dates or calendar-code day strings.
 *
 * DB status: scrape_status='error', last_success=null. Stubbing until
 * Edinburgh publishes a cleaner data source. Revive original from git
 * history if attempting again.
 */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'S12000036';
export const edinburghAdapter = plannedAdapter(
  GSS_CODE,
  'Jadu street directory + postcodes.io spatial — never succeeded in production',
);
export { GSS_CODE as EDINBURGH_GSS_CODE };
