/** East Renfrewshire (S12000011) — Puppeteer-only form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'S12000011';
export const eastRenfrewshireAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (JS-driven CMS form)',
);
export { GSS_CODE as EAST_RENFREWSHIRE_GSS_CODE };
