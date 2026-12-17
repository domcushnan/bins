/** Enfield (E09000010) — Puppeteer-only form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E09000010';
export const enfieldAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (JS-driven form)',
);
export { GSS_CODE as ENFIELD_GSS_CODE };
