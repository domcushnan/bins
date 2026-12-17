/** Mid and East Antrim (N09000008) — Puppeteer-only iframe form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'N09000008';
export const midEastAntrimAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (iframe-embedded JS form)',
);
export { GSS_CODE as MID_EAST_ANTRIM_GSS_CODE };
