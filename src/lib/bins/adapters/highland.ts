import { londonDateKey, highlandRescheduled } from '../collection-time';
import { firmstepPicker } from './_firmstep-picker';
/**
 * Highland Council bin day adapter.
 * GSS: S12000017
 *
 * Granicus/Firmstep AchieveService — public address picker + sessionFlowAdapter
 * wired via the shared _firmstep helpers. Highland's deployment namespaces
 * the form path under `/en/service/` (others use `/service/`).
 *
 * Collection lookup flow:
 *   1. acquireFirmstepSession → sid
 *   2. POST /apibroker/runLookup?id=660d44a698632&sid=...
 *      Body: { formValues: { "Your address": { propertyuprn: { value: UPRN } } } }
 *   3. Parse rows_data["0"] with bin-type-prefixed Date/Frequency columns.
 */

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

export const GSS_CODE = 'S12000017';

const BASE_URL = 'https://highland-self.achieveservice.com';
const SERVICE_NAME = 'Check_your_household_bin_collection_days';
const SERVICE_PATH = '/en/service/';
const LOOKUP_ID = '660d44a698632';

interface BinDef {
  dateKeyNew: string;
  dateKeyOld?: string;
  freqKeyNew?: string;
  freqKeyOld?: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}

const BIN_DEFS: BinDef[] = [
  { dateKeyNew: 'refuseNextDateNew',     dateKeyOld: 'refuseNextDateOld',
    freqKeyNew: 'refuseFrequencyNew',    freqKeyOld: 'refuseFrequencyOld',
    bin_type: 'general',   colour: 'grey',  label: 'Non-recyclable waste' },
  { dateKeyNew: 'fibresNextDateNew',     freqKeyNew: 'fibresFrequencyNew',
    bin_type: 'recycling', colour: 'blue',  label: 'Paper, card and cardboard recycling' },
  { dateKeyNew: 'containersNextDateNew', freqKeyNew: 'containersFrequencyNew',
    bin_type: 'recycling', colour: 'blue',  label: 'Plastics, metals and cartons recycling' },
  { dateKeyNew: 'recycleNextDateOld',    freqKeyNew: 'recycleFrequencyOld',
    bin_type: 'recycling', colour: 'blue',  label: 'Recycling' },
  { dateKeyNew: 'foodNextDateNew',       dateKeyOld: 'foodNextDateOld',
    freqKeyNew: 'foodFrequencyNew',      freqKeyOld: 'foodFrequencyOld',
    bin_type: 'food',      colour: 'green', label: 'Food waste' },
  { dateKeyNew: 'gardenNextDateNew',     dateKeyOld: 'gardenNextDateOld',
    freqKeyNew: 'gardenFrequencyNew',    freqKeyOld: 'gardenFrequencyOld',
    bin_type: 'garden',    colour: 'brown', label: 'Garden waste' },
];

function parseHighlandDate(raw: string): string | null {
  if (!raw?.trim()) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function parseFrequency(raw?: unknown): BinCollection['frequency'] {
  if (typeof raw !== 'string' || !raw) return 'unknown';
  if (/every\s+2\s+weeks?|fortnightly/i.test(raw)) return 'fortnightly';
  if (/weekly|every\s+week/i.test(raw)) return 'weekly';
  if (/monthly/i.test(raw)) return 'monthly';
  return 'unknown';
}

const sessionImpl = sessionFlowAdapter<FirmstepSession>({
  gss_code: GSS_CODE,
  acquireSession: () => acquireFirmstepSession(BASE_URL, SERVICE_NAME, SERVICE_PATH),

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (_address, session) => firmstepLookupUrl(BASE_URL, LOOKUP_ID, session),
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session, SERVICE_PATH),
    body: JSON.stringify({
      formValues: { 'Your address': { propertyuprn: { value: address.uprn } } },
    }),
  }),

  parseCollections: (text): BinCollection[] => {
    const row = firmstepRowsData(text)['0'];
    if (!row) return [];

    const today = londonDateKey(new Date());
    const startDate = row['CollectionTypeStartDate'];
    const effective = typeof startDate === 'string' ? parseHighlandDate(startDate.slice(0,10)) : null;
    const useNew = !effective || today>=effective;
    const split=useNew && !!(row.fibresNextDateNew || row.containersNextDateNew);

    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const def of BIN_DEFS) {
      if(split && def.dateKeyNew==='recycleNextDateOld') continue;
      if(!useNew && ['fibresNextDateNew','containersNextDateNew'].includes(def.dateKeyNew)) continue;
      const dateKey = (useNew || !def.dateKeyOld) ? def.dateKeyNew : def.dateKeyOld;
      const freqKey = (useNew || !def.freqKeyOld) ? (def.freqKeyNew ?? '') : (def.freqKeyOld ?? '');

      const rawDate = row[dateKey];
      if (typeof rawDate !== 'string' || !rawDate) continue;
      const iso = parseHighlandDate(rawDate);
      if (!iso || iso < today || highlandRescheduled(iso)) continue;

      const key = `${iso}:${def.bin_type}:${def.label}`;
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({
        bin_type: def.bin_type,
        date: iso,
        colour: def.colour,
        frequency: parseFrequency(row[freqKey]),
        notes: def.label,
      });
    }
    return out;
  },

  dedupe: false,
});

export const highlandAdapter: BinAdapter = {
  lookupAddresses(postcode:string):Promise<BinAddress[]>{
    return firmstepPicker(BASE_URL+'/en/service/'+SERVICE_NAME,postcode,'#Choose_Address','#postcode_search');
  },
  getCollections: sessionImpl.getCollections,
};
