// https://causewaycoastandglens.gov.uk/live/bins-and-recycling/bin-collections/collection-calendars
// All four 2026 (52710) and 2027 (54505) black/blue calendars checked
// 18 Dec 2026. The colours identify weeks, never the property's weekday.
// Never extrapolate beyond the reviewed calendar or guess from a BT prefix.
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';

export const GSS_CODE = 'N09000004';
const areas = ['Coleraine', 'Ballymoney', 'Limavady', 'Moyle'];
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

// Borough-wide update supersedes the printed calendars, including Limavady.
// https://ballymoney.buzz/archives/3209
const holiday: Record<string,string> = {
  '2026-12-25':'2026-12-27',
  '2027-01-01':'2027-01-02',
};
const moves: Record<string, Record<string,string>> = {
  Coleraine: {'2027-07-12':'2027-07-10', '2027-07-13':'2027-07-11'},
  Ballymoney: {'2027-07-12':'2027-07-10', '2027-07-13':'2027-07-11'},
  Limavady: {'2027-07-12':'2027-07-09'},
  Moyle: {'2027-07-12':'2027-07-10'},
};

export function causewayDates(id: string, now = new Date()) {
  const [version, area, day] = id.split('/');
  if (version !== 'week1' || !areas.includes(area) || !days.includes(day) || id !== 'week1/'+area+'/'+day) return [];
  const today = londonDateKey(now);
  const rows: BinCollection[] = [];
  const start = Date.UTC(2026,11,14 + days.indexOf(day));
  for (let week=0; week<=54; week++) {
    const nominal = new Date(start + week*7*86400000).toISOString().slice(0,10);
    if (nominal > '2027-12-31') continue;
    const date = holiday[nominal] ?? moves[area][nominal] ?? nominal;
    if (date < today) continue;
    const blue = (week%2 === 0) === (area === 'Limavady' || area === 'Moyle');
    rows.push({date, bin_type:blue ? 'recycling' : 'general', colour:blue ? 'blue' : 'black', frequency:'fortnightly',
      dateSource: date === nominal ? 'estimate' : 'holiday'});
    if (rows.length === 10) break;
  }
  return rows;
}

export const causewayCoastGlensAdapter: BinAdapter = {
  async lookupAddresses(postcode) {
    return areas.flatMap(area => days.map(day => ({
      uprn: 'week1/'+area+'/'+day, display: area+' · '+day, postcode,
    })));
  },
  async getCollections({uprn}) { return causewayDates(uprn); },
};
