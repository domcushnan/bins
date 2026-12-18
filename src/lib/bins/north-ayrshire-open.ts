// OGL v3, North Ayrshire Domestic Waste Collections and OS Open UPRN.
// See NORTH_AYRSHIRE.md. Never send this module or the full index to clients.
import data from './north-ayrshire-data.json';
import { londonDateKey } from './collection-time';
import type { BinCollection } from './types';
import type { PostcodeMatch } from './postcodes';

export const asOf=data.asOf;
const points=data.points.split(';').map(s=>s.split(',').map(Number));
const streams=['general','recycling','recycling','garden'] as const;
const colours=['grey','blue','purple','brown'];
const replacements:Record<string,string>={'2026-12-25':'2026-12-27','2027-01-01':'2027-01-03'};

// The later festive notice takes priority over nominal dates in the data.
// https://www.north-ayrshire.gov.uk/news/festive-period-bin-collection-information-all-areas-2
export function northDates(row:(string|null)[],today:string):BinCollection[] {
  const arran=row[0]==='Arran';
  const rows:BinCollection[]=[];
  for (const [i,type] of streams.entries()){
    const nominal=row[i+1];
    if(!nominal || !/^\d{4}-\d{2}-\d{2}$/.test(nominal)) continue;
    if(i===3 && nominal>='2026-12-25' && nominal<'2027-01-11') continue;
    if(arran && replacements[nominal]) continue;
    const date=replacements[nominal]??nominal;
    if(date<today) continue;
    const labels=['Grey · General waste',arran?'Blue · Mixed recycling':'Blue · Paper and cardboard',
      'Purple · Glass, cans, plastics and cartons','Brown · Food and garden waste'];
    rows.push({date,bin_type:type,colour:colours[i],frequency:'unknown',
      notes:labels[i],dateSource:date===nominal?'council':'holiday'});
  }
  return rows.sort((a,b)=>a.date.localeCompare(b.date));
}

export function northOptions(match:PostcodeMatch,now=new Date()){
  const {latitude,longitude,postcode}=match;
  if (match.gss_code!=='S12000021'||latitude==null||longitude==null) return [];
  const today=londonDateKey(now);
  if(today<asOf || Date.parse(today)-Date.parse(asOf)>=7*86400000) return [];
  const choices=[];
  const schedules=data.schedules.map(r=>northDates(r,today));
  for(const [y,x,k] of points){
    const dy=(y/1e6-latitude)*111200;
    if(Math.abs(dy)>1200) continue;
    const distance=Math.hypot(dy,(x/1e6-longitude)*62800);
    if(distance>1200 || !schedules[k]?.length)continue;
    choices.push({distance,arran:data.schedules[k][0]==='Arran',collections:schedules[k],address:{
      postcode,uprn:'na-'+y+'-'+x,display:'Collection point near '+postcode,
      point:{lat:y/1e6,lng:x/1e6,centreLat:latitude,centreLng:longitude}
    }});
  }
  return choices.sort((a,b)=>a.distance-b.distance).slice(0,250);
}
