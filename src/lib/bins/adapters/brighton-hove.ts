/** Brighton and Hove (E06000043) — Puppeteer-only iframe form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E06000043';
export const brightonHoveAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (server-rendered React/iframe form)',
);
export { GSS_CODE as BRIGHTON_HOVE_GSS_CODE };
