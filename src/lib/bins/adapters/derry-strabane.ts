/**
 * Derry City and Strabane District Council.
 * GSS: N09000005 — no per-address API identified (Bin-Ovation app only).
 */
import { plannedAdapter } from '../factories/planned';

export const GSS_CODE = 'N09000005';
export const derryStrabaneAdapter = plannedAdapter(
  GSS_CODE,
  'No per-address API — Bin-Ovation app only',
);
