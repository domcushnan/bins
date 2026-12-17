/** Mid Ulster (N09000009) — Puppeteer-only form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'N09000009';
export const midUlsterAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (JS-driven form)',
);
export { GSS_CODE as MID_ULSTER_GSS_CODE };
