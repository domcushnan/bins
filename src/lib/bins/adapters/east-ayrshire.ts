/**
 * East Ayrshire Council bin day adapter.
 * GSS: S12000008
 *
 * Recollect EU widget (area: EastAyrshireUK, service_id: 50014).
 * Wired via the shared _recollect helper.
 */

import { recollectAdapter } from './_recollect';

const GSS_CODE = 'S12000008';

export const eastAyrshireAdapter = recollectAdapter({
  gss_code: GSS_CODE,
  area: 'EastAyrshireUK',
  serviceId: 50014,
  referer: 'https://www.east-ayrshire.gov.uk/',
  flagMap: {
    RECYCLING: { bin_type: 'recycling', colour: 'blue'  },
    REFUSE:    { bin_type: 'general',   colour: 'grey'  },
    GARDEN:    { bin_type: 'garden',    colour: 'green' },
    FOOD:      { bin_type: 'food',      colour: 'green' },
    GLASS:     { bin_type: 'glass',     colour: 'green' },
    PAPER:     { bin_type: 'recycling', colour: 'blue'  },
    PLASTIC:   { bin_type: 'recycling', colour: 'blue'  },
    GENERAL:   { bin_type: 'general',   colour: 'grey'  },
  },
});

export { GSS_CODE as EAST_AYRSHIRE_GSS_CODE };
