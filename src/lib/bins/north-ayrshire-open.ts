// OGL v3, North Ayrshire Domestic Waste Collections and OS Open UPRN.
// See NORTH_AYRSHIRE.md. Never send this module or the full index to clients.
import directory from './north-ayrshire-postcodes.json';
import data from './north-ayrshire-data.json';
import { londonDateKey } from './collection-time';
import type { BinCollection } from './types';
import type { PostcodeMatch } from './postcodes';

export const asOf=data.asOf;
const points=data.points.split(';').map(s=>s.split(',').map(Number));
type Index=Record<string,[number,number,string][]>;
let index:Index|undefined;
const streams=['general','recycling','recycling','garden'] as const;
const colours=['grey','blue','purple','brown'];
const replacements:Record<string,string>={'2026-12-25':'2026-12-27','2027-01-01':'2027-01-03'};

const arranMoves:Record<string,string>={
  '2026-12-28':'2026-12-29','2026-12-29':'2026-12-30','2026-12-30':'2026-12-31',
  '2027-01-04':'2027-01-05','2027-01-05':'2027-01-06','2027-01-06':'2027-01-07',
};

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
    // The island file lists the regular Monday, Tuesday or Wednesday.
    // A shifted Tuesday may also be another round's nominal day. Require
    // the paired pre-Christmas weekday before moving any overlapping date.
    const anchor=arran && row.slice(1,3).find(d=>d && d>='2026-12-21' && d<='2026-12-23');
    const aligned=anchor && new Date(anchor).getUTCDay()===new Date(nominal).getUTCDay();
    const date=arran ? (aligned ? arranMoves[nominal]??nominal : nominal) : replacements[nominal]??nominal;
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
  const groups=index??=(JSON.parse(directory.points) as Index);
  const listed=new Map<string,string>();
  if(Object.hasOwn(groups,postcode)){
    for(const [y,x,name] of groups[postcode])listed.set(y+','+x,name);
  }
  const choices=[];
  const schedules=data.schedules.map(r=>northDates(r,today));
  for(const [y,x,k] of points){
    const dy=(y/1e6-latitude)*111200;
    // Retain all earlier nearby choices, then add exact postcode points
    // beyond the normal radius and outside the nearest 250.
    const name=listed.size ? listed.get(y+','+x) : undefined;
    const postcodeMatch=name!==undefined;
    if(!postcodeMatch && Math.abs(dy)>1200)continue;
    const distance=Math.hypot(dy,(x/1e6-longitude)*62800);
    if((!postcodeMatch && distance>1200) || !schedules[k]?.length)continue;
    choices.push({distance,arran:data.schedules[k][0]==='Arran',collections:schedules[k],address:{
      postcode,uprn:'na-'+y+'-'+x,display:name?name+', '+postcode:'Collection point near '+postcode,
      point:{lat:y/1e6,lng:x/1e6,centreLat:latitude,centreLng:longitude,postcodeMatch,distant:distance>3000}
    }});
  }
  return choices.sort((a,b)=>a.distance-b.distance)
    .filter((choice,i)=>i<250 || choice.address.point.postcodeMatch);
}
