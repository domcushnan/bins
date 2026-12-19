import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey, formatCollectionDate } from '../collection-time';
import calendar from './nuneaton-calendar.json';

// https://www.nuneatonandbedworth.gov.uk/bin-calendars
// Oct 2026 – Sep 2027, Mon–Fri A/B PDF pairs 365/362, 366/367, 368/364,
// 363/360, 361/359. MMDD and recycling round, lowercase for brown only.
// The opposite round is black. Use only coloured cells, including moved days.
export function nuneatonOptions(postcode:string, now=new Date()) {
  const today=londonDateKey(now);
  return Object.entries(calendar).flatMap(([day, cells])=>{
    const visits=cells.split(' ').map(cell=>({
      date:(cell.slice(0,2)>='10'?'2026':'2027')+'-'+cell.slice(0,2)+'-'+cell.slice(2,4),
      round:cell[4].toUpperCase(), garden:cell[4]===cell[4].toUpperCase(),
    }));
    const previous=visits.filter(v=>v.date<today).at(-1);
    const future=visits.filter(v=>v.date>=today);
    if (!previous || !future.length) return [];
    return ['A','B'].map(round=>{
      const collections:BinCollection[]=[];
      for(const v of future){
        const common={date:v.date,frequency:'fortnightly',dateSource:'calendar'} as const;
        if (v.round!==round) collections.push({...common,bin_type:'general',colour:'black'});
        else {
          collections.push({...common,bin_type:'recycling',colour:'brown'});
          if (v.garden) collections.push({...common,bin_type:'garden',colour:'green',notes:'Subscribers only'});
        }
      }
      const name=day+' '+round;
      const display=name+' · '+formatCollectionDate(previous.date).replace(day+' ','')+' · '+(previous.round===round?'Brown lid recycling':'Black waste');
      const uprn=['nb27',postcode.replace(/\s/g,'').toUpperCase(),day,round].join('-');
      return {choice:{postcode,uprn,display},collections,address:name+' calendar'};
    });
  });
}

function select(pc:string,id:string){
  return nuneatonOptions(pc).find(o=>o.choice.uprn===id);
}

export const nuneatonAdapter:BinAdapter={
  async lookupAddresses(pc){return nuneatonOptions(pc).map(o=>o.choice);},
  async lookupSelection(pc,id){
    const selected=select(pc,id);
    return selected?{address:selected.address,collections:selected.collections}:null;
  },
  async getCollections({postcode,uprn}){return select(postcode,uprn)?.collections??[];},
};
