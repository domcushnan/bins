// https://causewaycoastandglens.gov.uk/live/bins-and-recycling/bin-collections/collection-calendars
// All four 2026 (52710) and 2027 (54505) black/blue calendars checked
// 18 Dec 2026. The colours identify weeks, never the property's weekday.
// Never extrapolate beyond the reviewed calendar or guess from a BT prefix.
import calendar from './causeway-calendar.json';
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

// Printed weekdays from 14 Dec 2026 through Dec 2027. Coleraine and
// Ballymoney match on all 275 days. Moyle and Limavady reverse every colour.
// Keep the printed dates even when a holiday moves the actual pickup.
const printed = Object.entries(calendar).flatMap(([month, bands]) =>
  (['blue','black'] as const).flatMap(colour => bands[colour].map(n => {
    const nominal = month+'-'+String(n).padStart(2,'0');
    return {nominal, weekday:new Date(nominal).getUTCDay(), colour};
  }))
).sort((a,b)=>a.nominal.localeCompare(b.nominal));

export function causewayDates(id: string, now = new Date()) {
  const [version, area, day] = id.split('/');
  if (version !== 'week1' || !areas.includes(area) || !days.includes(day) || id !== 'week1/'+area+'/'+day) return [];
  const today = londonDateKey(now);
  const rows: BinCollection[] = [];
  const weekday = days.indexOf(day)+1;
  const reverse = area === 'Limavady' || area === 'Moyle';
  for (const {nominal, weekday: printedDay, colour} of printed) {
    if (printedDay !== weekday) continue;
    const date = holiday[nominal] ?? moves[area][nominal] ?? nominal;
    if (date < today) continue;
    const blue = (colour === 'blue') !== reverse;
    rows.push({date, bin_type:blue ? 'recycling' : 'general', colour:blue ? 'blue' : 'black', frequency:'fortnightly',
      ...(date===nominal?{dateSource:'calendar' as const}:{dateSource:'holiday' as const,usualDate:nominal})});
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
