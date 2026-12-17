/** Wrexham (W06000006) — Puppeteer-only form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'W06000006';
export const wrexhamAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (JS-driven form)',
);
export { GSS_CODE as WREXHAM_GSS_CODE };
