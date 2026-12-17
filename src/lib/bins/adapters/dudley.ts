/** Dudley (E08000027) — AchieveForms lookup IDs are placeholders; cannot work. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E08000027';
export const dudleyAdapter = plannedAdapter(
  GSS_CODE,
  'AchieveForms runLookup IDs unknown — needs live-form XHR capture',
);
export { GSS_CODE as DUDLEY_GSS_CODE };
