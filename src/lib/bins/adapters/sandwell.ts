/** Sandwell (E08000028) — AchieveForms lookup IDs are placeholders; cannot work. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E08000028';
export const sandwellAdapter = plannedAdapter(
  GSS_CODE,
  'AchieveForms runLookup IDs unknown — needs live-form XHR capture',
);
export { GSS_CODE as SANDWELL_GSS_CODE };
