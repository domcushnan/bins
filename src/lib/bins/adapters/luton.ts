/**
 * Luton Borough Council bin day adapter.
 * GSS: E06000032
 *
 * The public Find address button fills a Select2 picker. Read its offered
 * values in the embedded form, then use the existing dated
 * sessionFlowAdapter via shared _firmstep helpers.
 *
 * Collection lookup flow:
 *   1. acquireFirmstepSession → sid
 *   2. POST /apibroker/runLookup?id=65cb710f8d525&sid=...
 *      Body: { formValues: { "Find my bin collection date": { id: { value: "1-{UPRN}" } } } }
 *   3. rows_data entries have an `html` field — <tr><td>Date</td><td>BinType</td></tr> rows.
 */

import { load } from 'cheerio';
import { publicForm } from './_public-form';
import { londonToday } from './_devon-address-finder';
import { parseUkDate, dedupeCollections } from '../parsing';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import {
  acquireFirmstepSession,
  firmstepLookupUrl,
  firmstepLookupHeaders,
  firmstepRowsData,
  type FirmstepSession,
} from './_firmstep';

export const GSS_CODE = 'E06000032';

const BASE_URL = 'https://myforms.luton.gov.uk';
const SERVICE_NAME = 'Find_my_bin_collection_date';
const LOOKUP_ID = '65cb710f8d525';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|domestic|residual|rubbish|black|grey|gray|refuse/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|general|domestic|residual|refuse/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

export function parseLuton(text: string, now = new Date()): BinCollection[] {
  const out: BinCollection[] = [];
  const today = londonToday(now);
  for (const row of Object.values(firmstepRowsData(text))) {
    // table has one service per row. table2 combines services for display.
    const html = [row.table, row.html, row.display, row.table2].find(v =>
      typeof v === 'string' && /<tr/i.test(v));
    if (typeof html !== 'string') continue;
    const $ = load(html);
    $('tr').each((_,tr) => {
      const cells = $(tr).find('td');
      const date = parseUkDate(cells.first().text().trim().replace(/\s+/g,' '),now);
      if (!date || date < today) return;
      const label = cells.eq(1).text().trim();
      if (/unrecognised|sweep street|cleanse str/i.test(label)) return;
      const bin_type = inferBinType(label);
      if (bin_type !== 'other') out.push({ date, bin_type, colour: inferColour(label), frequency:'unknown', notes:label });
    });
  }
  return dedupeCollections(out);
}

const sessionImpl = sessionFlowAdapter<FirmstepSession>({
  gss_code: GSS_CODE,
  acquireSession: () => acquireFirmstepSession(BASE_URL, SERVICE_NAME),

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (_address, session) => firmstepLookupUrl(BASE_URL, LOOKUP_ID, session),
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session),
    body: JSON.stringify({
      formValues: {
        'Find my bin collection date': { id: { value: `1-${address.uprn}` } },
      },
    }),
  }),

  parseCollections: text => parseLuton(text),

  dedupe: false,
});

export function lutonChoices(options:Pick<BinAddress,'uprn'|'display'>[],postcode:string){
  const rows = new Map<string,BinAddress>();
  const compact=postcode.replace(/\s/g,'').toUpperCase();
  for(const {uprn,display} of options){
    if(!/^\d{5,12}$/.test(uprn) || !display.replace(/\s/g,'').toUpperCase().includes(compact)) continue;
    rows.set(uprn,{uprn,display,postcode});
  }
  return [...rows.values()];
}

export const lutonAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    return publicForm(BASE_URL+'/service/'+SERVICE_NAME,async page=>{
      const frame=await page.waitForFrame(f=>f.url().startsWith(BASE_URL+'/fillform/'));
      await frame.waitForSelector('#postcodeInput',{visible:true});
      await frame.type('#postcodeInput',pc);
      await page.keyboard.press('Tab');
      await frame.waitForSelector('#findAddress',{visible:true});
      await frame.click('#findAddress');
      await frame.waitForSelector('#selectAddress option:nth-child(2)');
      const options=await frame.$$eval('#selectAddress option',els=>els.map(e=>({
        uprn:e.getAttribute('value')||'',display:e.textContent?.trim()||'',
      })));
      return lutonChoices(options,pc);
    });
  },
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as LUTON_GSS_CODE };
