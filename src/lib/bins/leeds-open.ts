import {createHash} from 'node:crypto';
import source from './leeds-open.json';
import {daysBetween,londonDateKey} from './collection-time';
import type {BinCollection} from './types';

// Household waste collections © Leeds City Council 2026, Open Government Licence v3.
// https://datamillnorth.org/dataset/household-waste-collections-ep6lz
// The public files use premises IDs, not UPRNs. Neither is needed in the picker.
const schedules:[string,'G'|'B'][][]=JSON.parse(source.schedules);
let streets:Record<string,[string,Record<string,number>]>|undefined;

export function leedsOptions(postcode:string,now:Date){
  const today=londonDateKey(now);
  if(today<source.published || daysBetween(source.published,today)>7)return [];
  const index=streets??=(JSON.parse(source.streets) as NonNullable<typeof streets>);
  if(!Object.hasOwn(index,postcode))return [];
  const [road,homes]=index[postcode];
  return Object.entries(homes).map(([number,id])=>{
    const display=number+' '+road+', '+postcode;
    const key=createHash('sha256').update(display).digest('hex').slice(0,24);
    const collections:BinCollection[]=schedules[id].filter(([date])=>date>=today)
      .map(([date,colour])=>({date,dateSource:'council',frequency:'unknown',
        bin_type:colour==='B'?'general':'recycling',colour:colour==='B'?'black':'green'}));
    return {choice:{display,postcode,uprn:'lds-open-'+key},address:display,collections,
      published:source.published};
  });
}
