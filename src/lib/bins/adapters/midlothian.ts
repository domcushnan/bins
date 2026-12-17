/** Midlothian (S12000019) — blocked: Granicus login required. */
import { plannedAdapter } from '../factories/planned';

export const GSS_CODE = 'S12000019';
export const midlothianAdapter = plannedAdapter(
  GSS_CODE,
  'Blocked — Granicus login required',
);
