/** Croydon (E09000008) — Puppeteer-only form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E09000008';
export const croydonAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (JS-driven form)',
);
export { GSS_CODE as CROYDON_GSS_CODE };
