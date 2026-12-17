/** Angus (S12000041) — AchieveForms SPA, headless browser required. */
import { plannedAdapter } from '../factories/planned';

export const GSS_CODE = 'S12000041';
export const angusAdapter = plannedAdapter(
  GSS_CODE,
  'AchieveForms SPA requires headless browser',
);
