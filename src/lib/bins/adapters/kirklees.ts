import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';

export const GSS_CODE = 'E08000034';
export { GSS_CODE as KIRKLEES_GSS_CODE };

// Published date columns, November 2026 – December 2027. Neither column
// identifies a household. Residents match the colour on their last visit.
// https://www.kirklees.gov.uk/beta/your-property-bins-recycling/your-bins/PDF/
// MONWKBD.pdf, TUEWKAC.pdf, TUEWKBD.pdf, WEDWKAC.pdf, THUWKAC.pdf, THUWKBD.pdf
// https://kirkleestogether.co.uk/2026/12/09/christmas-bin-collections-2026/
const columns:Record<string,string[][]>={
  Monday: [
    '2026-11-02 2026-11-16 2026-11-30 2026-12-14 2027-01-04 2027-01-18 2027-02-01 2027-02-15 2027-03-01 2027-03-15 2027-03-29 2027-04-12 2027-04-26 2027-05-10 2027-05-24 2027-06-07 2027-06-21 2027-07-05 2027-07-19 2027-08-02 2027-08-16 2027-08-30 2027-09-13 2027-09-27 2027-10-11 2027-10-25 2027-11-08 2027-11-22 2027-12-06 2027-12-20'.split(' '),
    '2026-11-09 2026-11-23 2026-12-07 2026-12-21 2027-01-11 2027-01-25 2027-02-08 2027-02-22 2027-03-08 2027-03-22 2027-04-05 2027-04-19 2027-05-03 2027-05-17 2027-05-31 2027-06-14 2027-06-28 2027-07-12 2027-07-26 2027-08-09 2027-08-23 2027-09-06 2027-09-20 2027-10-04 2027-10-18 2027-11-01 2027-11-15 2027-11-29 2027-12-13'.split(' '),
  ],
  Tuesday: [
    '2026-11-03 2026-11-17 2026-12-01 2026-12-15 2027-01-05 2027-01-19 2027-02-02 2027-02-16 2027-03-02 2027-03-16 2027-03-30 2027-04-13 2027-04-27 2027-05-11 2027-05-25 2027-06-08 2027-06-22 2027-07-06 2027-07-20 2027-08-03 2027-08-17 2027-08-31 2027-09-14 2027-09-28 2027-10-12 2027-10-26 2027-11-09 2027-11-23 2027-12-07 2027-12-21'.split(' '),
    '2026-11-10 2026-11-24 2026-12-08 2026-12-22 2027-01-12 2027-01-26 2027-02-09 2027-02-23 2027-03-09 2027-03-23 2027-04-06 2027-04-20 2027-05-04 2027-05-18 2027-06-01 2027-06-15 2027-06-29 2027-07-13 2027-07-27 2027-08-10 2027-08-24 2027-09-07 2027-09-21 2027-10-05 2027-10-19 2027-11-02 2027-11-16 2027-11-30 2027-12-14'.split(' '),
  ],
  Wednesday: [
    '2026-11-04 2026-11-18 2026-12-02 2026-12-16 2027-01-06 2027-01-20 2027-02-03 2027-02-17 2027-03-03 2027-03-17 2027-03-31 2027-04-14 2027-04-28 2027-05-12 2027-05-26 2027-06-09 2027-06-23 2027-07-07 2027-07-21 2027-08-04 2027-08-18 2027-09-01 2027-09-15 2027-09-29 2027-10-13 2027-10-27 2027-11-10 2027-11-24 2027-12-08 2027-12-22'.split(' '),
    '2026-11-11 2026-11-25 2026-12-09 2026-12-23 2027-01-13 2027-01-27 2027-02-10 2027-02-24 2027-03-10 2027-03-24 2027-04-07 2027-04-21 2027-05-05 2027-05-19 2027-06-02 2027-06-16 2027-06-30 2027-07-14 2027-07-28 2027-08-11 2027-08-25 2027-09-08 2027-09-22 2027-10-06 2027-10-20 2027-11-03 2027-11-17 2027-12-01 2027-12-15'.split(' '),
  ],
  Thursday: [
    '2026-11-05 2026-11-19 2026-12-03 2026-12-17 2027-01-07 2027-01-21 2027-02-04 2027-02-18 2027-03-04 2027-03-18 2027-04-01 2027-04-15 2027-04-29 2027-05-13 2027-05-27 2027-06-10 2027-06-24 2027-07-08 2027-07-22 2027-08-05 2027-08-19 2027-09-02 2027-09-16 2027-09-30 2027-10-14 2027-10-28 2027-11-11 2027-11-25 2027-12-09 2027-12-23'.split(' '),
    '2026-11-12 2026-11-26 2026-12-10 2026-12-24 2027-01-14 2027-01-28 2027-02-11 2027-02-25 2027-03-11 2027-03-25 2027-04-08 2027-04-22 2027-05-06 2027-05-20 2027-06-03 2027-06-17 2027-07-01 2027-07-15 2027-07-29 2027-08-12 2027-08-26 2027-09-09 2027-09-23 2027-10-07 2027-10-21 2027-11-04 2027-11-18 2027-12-02 2027-12-16'.split(' '),
  ],
};

function options(postcode:string,now:Date) {
  const today=londonDateKey(now);
  const rows:Array<{choice:BinAddress,collections:BinCollection[]}>=[];
  for(const [day,pair] of Object.entries(columns)){
    const previous=pair.flat().filter(d=>d<today).sort().at(-1);
    if(!previous) continue;
    const printed=new Date(previous).toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'});
    for(const grey of [0,1]){
      const collections:BinCollection[]=[];
      for(const [index,dates] of pair.entries()){
        for(const date of dates){
          if(date<today) continue;
          collections.push({date,bin_type:index===grey?'general':'recycling',
            colour:index===grey?'grey':'green',frequency:'fortnightly',dateSource:'calendar'});
        }
      }
      if(!collections.length) continue;
      // The ID stays stable when the most recent visit rolls forward.
      const display=day+' '+printed+' · '+(pair[grey].includes(previous)?'Grey waste':'Green recycling');
      const uprn=['kw27',postcode.replace(/\s/g,'').toUpperCase(),day,grey].join('-');
      rows.push({choice:{postcode,uprn,display},collections:collections.sort((a,b)=>a.date.localeCompare(b.date))});
    }
  }
  return rows;
}

export function kirkleesChoices(postcode:string,now=new Date()){
  return options(postcode,now).map(o=>o.choice);
}
export function kirkleesSelection(postcode:string,id:string,now=new Date()){
  const match=options(postcode,now).find(o=>o.choice.uprn===id);
  return match?{address:'Calendar matched by '+match.choice.display,collections:match.collections}:null;
}
export const kirkleesAdapter:BinAdapter={
  async lookupAddresses(pc){return kirkleesChoices(pc);},
  async lookupSelection(pc,id){return kirkleesSelection(pc,id);},
  async getCollections({postcode,uprn}){return kirkleesSelection(postcode,uprn)?.collections??[];},
};

// Match only a complete prefix of a single printed calendar, never a
// weekday alone. Preserve the original provenance of all direct visits.
export function matchKirkleesCalendar(postcode:string,visits:BinCollection[],now:Date){
  const core=visits.filter(v=>v.bin_type==='general'||v.bin_type==='recycling');
  if(!core.some(v=>v.bin_type==='general')||!core.some(v=>v.bin_type==='recycling'))return visits;
  const matches=options(postcode,now).filter(({collections})=>core.every((v,i)=>
    collections[i]?.date===v.date && collections[i].bin_type===v.bin_type));
  if(matches.length!==1)return visits;
  return visits.concat(matches[0].collections.slice(core.length)).sort((a,b)=>a.date.localeCompare(b.date));
}
