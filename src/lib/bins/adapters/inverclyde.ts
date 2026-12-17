/** Inverclyde (S12000018) — custom GIS mapping platform, Playwright needed. */
import { plannedAdapter } from '../factories/planned';

export const GSS_CODE = 'S12000018';
export const inverclydeAdapter = plannedAdapter(
  GSS_CODE,
  'Custom GIS mapping platform, Playwright likely needed',
);
