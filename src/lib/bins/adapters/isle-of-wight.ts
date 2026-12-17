/** Isle of Wight (E06000046) — Puppeteer-only form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E06000046';
export const isleOfWightAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (JS-driven form)',
);
export { GSS_CODE as ISLE_OF_WIGHT_GSS_CODE };
