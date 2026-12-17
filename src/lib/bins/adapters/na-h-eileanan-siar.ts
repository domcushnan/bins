/**
 * Na h-Eileanan Siar (Western Isles / Comhairle nan Eilean Siar) bin day adapter.
 * GSS: S12000013
 *
 * Area-level PDF calendars per island group. HS postcode prefix maps to
 * the area name; pdfAdapter delegates collection lookup to the shared
 * bin_pdf_schedules pipeline.
 */

import { pdfAdapter } from '../factories/pdf';

export const GSS_CODE = 'S12000013';

const POSTCODE_AREA: Record<string, string> = {
  HS1: 'Lewis and Harris',
  HS2: 'Lewis and Harris',
  HS3: 'Lewis and Harris',
  HS4: 'Uist and Barra',
  HS5: 'Uist and Barra',
  HS6: 'Uist and Barra',
  HS7: 'Uist and Barra',
  HS8: 'Uist and Barra',
  HS9: 'Uist and Barra',
};

export const naHEileananSiarAdapter = pdfAdapter({
  gss_code: GSS_CODE,
  resolveArea: (postcode) => {
    const prefix = postcode.trim().toUpperCase().match(/^(HS\d)/)?.[1];
    return prefix ? (POSTCODE_AREA[prefix] ?? null) : null;
  },
});
