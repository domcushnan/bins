/**
 * Royal Borough of Greenwich bin day adapter.
 * GSS: E09000011
 *
 *   Address: GET /apps/waste-collection/source.php?term={pc}
 *            → JSON array (strings or {label, value}); the address string
 *              itself is what the collection endpoint needs as the key
 *              (stored as uprn).
 *   Collection: POST /apps/waste-collection/ajax-response-uprn.php
 *               body: address={encoded address string}
 *               → { Day, Frequency } where Frequency is Weekly, Week A or Week B.
 * The public checker assigns weekly blue and green bins to all three options.
 * Only the black bin uses the lettered collection calendar.
 */
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import {londonDateKey} from '../collection-time';
import {greenwichDates} from './_london-holidays';

const GSS_CODE = 'E09000011';

const BASE_URL = 'https://www.royalgreenwich.gov.uk/site/custom_scripts/apps/waste-collection';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

export const greenwichAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => `${BASE_URL}/source.php?term=${encodeURIComponent(postcode)}`,
  addressRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, */*',
      'Referer': 'https://www.royalgreenwich.gov.uk/',
    },
  }),
  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    const out: BinAddress[] = [];
    for (const item of json) {
      let display: string;
      if (typeof item === 'string') display = item.trim();
      else if (item && typeof item === 'object' && 'value' in item) {
        display = String((item as { value: unknown }).value).trim();
      } else continue;
      if (!display) continue;
      out.push({ uprn: display, display, postcode });
    }
    return out;
  },

  collectionUrl: () => `${BASE_URL}/ajax-response-uprn.php`,
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, */*',
      'Origin': 'https://www.royalgreenwich.gov.uk',
      'Referer': 'https://www.royalgreenwich.gov.uk/',
    },
    body: `address=${encodeURIComponent(address.uprn)}`,
  }),
  parseCollections: (json): BinCollection[] => {
    if (typeof json === 'string') return [];
    if (!json || typeof json !== 'object') return [];
    const {Day,Frequency}=json as {Day?:string,Frequency?:string};
    if(typeof Day!=='string'||typeof Frequency!=='string') return [];
    return greenwichDates(weekdays.indexOf(Day.trim()),Frequency.trim(),londonDateKey(new Date()));
  },
});

export { GSS_CODE as GREENWICH_GSS_CODE };
