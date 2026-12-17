/** Fife (S12000015) — Verint Cloud Services API requires authenticated session. */
import { plannedAdapter } from '../factories/planned';

export const FIFE_GSS_CODE = 'S12000015';
export const fifeAdapter = plannedAdapter(
  FIFE_GSS_CODE,
  'Verint portal requires authenticated session',
);
