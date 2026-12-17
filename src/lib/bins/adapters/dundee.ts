/** Dundee (S12000042) — mybins.co.uk database unpopulated by council. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'S12000042';
export const dundeeAdapter = plannedAdapter(
  GSS_CODE,
  'dundee-mybins.co.uk database empty — awaiting council data load',
);
export { GSS_CODE as DUNDEE_GSS_CODE };
