/** Newry, Mourne and Down (N09000010) — interactive form, no public API.
 *  Valid postcode prefixes: BT23, BT24, BT25, BT27, BT30–BT35, BT60.
 */
import { plannedAdapter } from '../factories/planned';

export const GSS_CODE = 'N09000010';
export const newryMourneDownAdapter = plannedAdapter(
  GSS_CODE,
  'Interactive JS form with non-public API; no postcode→zone mapping',
);
