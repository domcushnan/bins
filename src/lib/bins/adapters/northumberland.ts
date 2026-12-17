/** Northumberland (E06000057) — WAF-blocked (Barracuda/Cloudflare); no API. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E06000057';
export const northumberlandAdapter = plannedAdapter(
  GSS_CODE,
  'No server-accessible API (WAF blocked)',
);
export { GSS_CODE as NORTHUMBERLAND_GSS_CODE };
