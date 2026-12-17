/**
 * Stirling Council bin day adapter.
 * GSS: S12000030
 *
 * Recollect EU widget (area: StirlingUK, service_id: 50013).
 * Wired via the shared _recollect helper.
 */

import { recollectAdapter } from './_recollect';

export const GSS_CODE = 'S12000030';

export const stirlingAdapter = recollectAdapter({
  gss_code: GSS_CODE,
  area: 'StirlingUK',
  serviceId: 50013,
  referer: 'https://stirling.gov.uk/',
  flagMap: {
    REFUSE:    { bin_type: 'general',    colour: 'grey'  },
    PLASTIC:   { bin_type: 'recycling',  colour: 'blue'  },
    RECYCLING: { bin_type: 'recycling',  colour: 'blue'  },
    GARDEN:    { bin_type: 'garden',     colour: 'green' },
    FOOD:      { bin_type: 'food',       colour: 'green' },
    GLASS:     { bin_type: 'glass',      colour: 'green' },
    PAPER:     { bin_type: 'recycling',  colour: 'blue'  },
  },
});
