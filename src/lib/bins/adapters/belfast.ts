/**
 * Belfast City Council (N09000003) — never succeeded in prod.
 *
 * ASP.NET WebForms 3-step flow with dynamic form-field detection
 * (ctl00$MainContent$* namespace, button name varies). DB status:
 * scrape_status='error', last_success=null. Stubbing until either:
 *   - The 458-LOC implementation gets a maintenance pass to fix the
 *     field-detection logic, OR
 *   - Belfast publishes a clean public API.
 *
 * Revive the original from git history if attempting again.
 */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'N09000003';
export const belfastAdapter = plannedAdapter(
  GSS_CODE,
  'ASP.NET WebForms 3-step flow — never succeeded in production',
);
export { GSS_CODE as BELFAST_GSS_CODE };
