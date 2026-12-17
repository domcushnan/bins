/** Lewisham (E09000023) — collection lookup behind Sitecore CSRF; needs browser session. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E09000023';
export const lewishamAdapter = plannedAdapter(
  GSS_CODE,
  'Sitecore CSRF on /api/roundsinformation — requires browser session',
);
export { GSS_CODE as LEWISHAM_GSS_CODE };
