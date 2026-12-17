/**
 * Birmingham City Council (E08000025) — Yotta Alloy waste backend broken.
 *
 * The Jadu XFP form's address-search step (page 1) works, but the
 * Yotta Alloy waste-management backend that should serve the
 * collection dates does not return data — the form always reverts to
 * page 1 instead of advancing to the schedule view. Confirmed not
 * working in prod (last_success: null since the integration started).
 *
 * Revive the original 380-LOC implementation from git history if
 * the council fixes their backend.
 */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E08000025';
export const birminghamAdapter = plannedAdapter(
  GSS_CODE,
  'Yotta Alloy waste backend returns no data — form always reverts to page 1',
);
export { GSS_CODE as BIRMINGHAM_GSS_CODE };
