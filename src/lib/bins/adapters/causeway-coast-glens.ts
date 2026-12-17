/**
 * Causeway Coast and Glens Borough Council bin day adapter.
 * GSS: N09000004
 *
 * Area-level PDF calendars (2026) per district (Ballymoney, Coleraine,
 * Limavady, Moyle). BT postcode prefix maps to district; pdfAdapter
 * delegates the collection lookup to bin_pdf_schedules.
 *
 * Note: BT53 straddles Ballymoney/Moyle; defaults to Moyle. Brown bins
 * not downloadable from the council site (contact them directly).
 */

import { pdfAdapter } from '../factories/pdf';

export const GSS_CODE = 'N09000004';

const POSTCODE_AREA: Record<string, string> = {
  BT43: 'Ballymoney',
  BT44: 'Ballymoney',
  BT51: 'Coleraine',
  BT52: 'Coleraine',
  BT49: 'Limavady',
  BT53: 'Moyle',
  BT54: 'Moyle',
  BT55: 'Moyle',
  BT56: 'Moyle',
  BT57: 'Moyle',
};

export const causewayCoastGlensAdapter = pdfAdapter({
  gss_code: GSS_CODE,
  resolveArea: (postcode) => {
    const prefix = postcode.trim().toUpperCase().match(/^(BT\d{2})/)?.[1];
    return prefix ? (POSTCODE_AREA[prefix] ?? null) : null;
  },
});
