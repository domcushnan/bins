import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';

// https://www.rossendale.gov.uk/downloads/download/11811/waste-and-recycling-calendars-2024-to-2026
// © Copyright 2017 Rossendale Borough Council. Dates checked on 18 Dec 2026.
// Each pair of columns gives the December–March collection days for:
// A general / B recycling, then B general / A recycling. The weekday-only
// calendars split the latter into paper and containers. No weekly 1A listed.
const rounds = [
  ['Tuesday',   '1230 0112 0126 0209 0223 0309 0323', '1222 0106 0119 0202 0216 0302 0316 0330'],
  ['Wednesday', '1231 0113 0127 0210 0224 0310 0324', '1223 0107 0120 0203 0217 0303 0317 0331'],
  ['Thursday',  '0104 0114 0128 0211 0225 0311 0325', '1224 0108 0121 0204 0218 0304 0318'],
  ['Friday',    '1218 0105 0115 0129 0212 0226 0312 0326', '1229 0109 0122 0205 0219 0305 0319'],
];
const paper = new Set('1222 1223 1224 1229 0119 0120 0121 0122 0216 0217 0218 0219 0316 0317 0318 0319'.split(' '));

export function rossendaleOptions(postcode:string, now=new Date()){
  const today=londonDateKey(now);
  if(today<'2026-12-18' || today>'2027-03-31') return [];
  return rounds.flatMap(([day,a,b],index)=>{
    const variants=['Zone A','Zone B','Weekly A','Weekly B','Split'];
    return variants.flatMap(variant=>{
      if(!index && variant==='Weekly A') return [];
      const split=variant==='Split';
      const weekly=variant.startsWith('Weekly');
      const name=split?'Separate paper and container weeks':variant.replace(' ', ' '+(index+1));
      const display=day+' · '+name;
      const collections:BinCollection[]=[];
      for (const [col,dates] of [a,b].entries()){
        const refuse=col===(variant.endsWith('B')?1:0);
        for (const key of dates.split(' ')){
          const date=(key.startsWith('12')?'2026':'2027')+'-'+key.slice(0,2)+'-'+key.slice(2);
          if(date<today) continue;
          const common={date,dateSource:'calendar'} as const;
          if(weekly || refuse) collections.push({...common,bin_type:'general',colour:'green',frequency:weekly?'weekly':'fortnightly'});
          if(!refuse) collections.push({...common,bin_type:'recycling',
            colour:split?(paper.has(key)?'grey':'blue'):'unknown',frequency:split?'unknown':'fortnightly'});
          collections.push({...common,bin_type:'food',colour:'unknown',frequency:'weekly'});
        }
      }
      if(!collections.length) return [];
      const uprn=['rs27',postcode.toUpperCase().replace(/\s/g,''),day,variant.replace(' ','')].join('-');
      return [{choice:{postcode,uprn,display},collections:collections.sort((x,y)=>x.date.localeCompare(y.date))}];
    });
  });
}

export const rossendaleAdapter:BinAdapter={
  async lookupAddresses(pc){return rossendaleOptions(pc).map(row=>row.choice);},
  async lookupSelection(pc,id){
    const match=rossendaleOptions(pc).find(row=>row.choice.uprn===id);
    return match?{address:match.choice.display+' calendar',collections:match.collections}:null;
  },
  async getCollections({postcode,uprn}){
    return rossendaleOptions(postcode).find(row=>row.choice.uprn===uprn)?.collections??[];
  },
};

// Several calendars share dates but specify different containers. Require
// the entire remaining published sequence and only add common food dates.
export function matchRossendale(postcode:string,visits:BinCollection[],now:Date):BinCollection[]{
  if(!visits.length)return [];
  const signature=(events:BinCollection[])=>events.map(e=>e.date+'/'+e.bin_type).sort().join('|');
  const expected=signature(visits);
  const matches=rossendaleOptions(postcode,now).filter(row=>
    signature(row.collections.filter(e=>e.bin_type!=='food'))===expected);
  if(!matches.length)return [];
  const food=matches[0].collections.filter(e=>e.bin_type==='food');
  if(matches.some(m=>signature(m.collections.filter(e=>e.bin_type==='food'))!==signature(food)))return [];
  return [...visits,...food].sort((a,b)=>a.date.localeCompare(b.date));
}
