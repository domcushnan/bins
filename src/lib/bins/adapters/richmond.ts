/** Richmond upon Thames (E09000027) — My Richmond SPA, Playwright required. */
import { plannedAdapter } from '../factories/planned';

export const GSS_CODE = 'E09000027';
export const richmondAdapter = plannedAdapter(
  GSS_CODE,
  'My Richmond is a JS-only SPA — Playwright required',
);
export { GSS_CODE as RICHMOND_GSS_CODE };
