/**
 * Manchester City Council (E08000003) — Verint 5-step auth flow; never succeeded in prod.
 *
 * Manchester uses Verint eForms Cloud Services with a 5-step auth flow:
 *   1. GET /api/citizen → auth token
 *   2. GET /api/form/{name} → auth token
 *   3. POST /api/custom?action=widget-property-search → verint property ID
 *   4. POST /api/setobjectid → OS UPRN
 *   5. POST /api/custom?action=bin_checker-get_bin_col_info → HTML widgets per bin
 *
 * DB status: scrape_status='error', last_success=null. The Verint API
 * has likely changed since the original integration — stubbing until a
 * maintenance pass refreshes the action names. Revive from git history
 * (and verint-gm.ts shared module) if attempting again.
 */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E08000003';
export const manchesterAdapter = plannedAdapter(
  GSS_CODE,
  'Verint 5-step auth flow — never succeeded in production',
);
export { GSS_CODE as MANCHESTER_GSS_CODE };
