import dates from '../teignbridge-rounds.json';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';

// District calendars, December to March rows of each weekday's wk1 and wk2.
// https://sharedfiles.strata.solutions/tdc/collectioncalendars/Tuesday_wk_1.pdf
// Red cells suspend the garden service only. All columns include recycling.
// https://zone.recycledevon.org/wp-content/uploads/Teignbridge_refuse_and_recycling_service_leaflet.pdf
const label=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
export function teignbridgeOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const choices=[];
  for(const [key,calendar] of Object.entries(dates)){
    const entries=Object.entries(calendar);
    const visits:BinCollection[]=[];
    let previous='';
    for(const [date,kind] of entries){
      if(date<today){
        if(kind==='waste')previous=label.format(new Date(date));
        continue;
      }
      const common={date,dateSource:'calendar' as const,frequency:'unknown' as const};
      if(kind==='waste')visits.push({...common,bin_type:'general',colour:'black',notes:'Black refuse bin'});
      visits.push({...common,bin_type:'recycling',colour:'unknown',notes:'Recycling boxes and sack'},
        {...common,bin_type:'food',colour:'unknown',notes:'Food caddy'});
      if(kind==='garden')visits.push({...common,bin_type:'garden',colour:'green',notes:'Garden waste (subscribers only)'});
    }
    if(!visits.length||!previous)continue;
    const address=key.slice(0,-1)+' · Week '+key.slice(-1);
    const display=address+' · Black bin due '+previous;
    const uprn='tdc26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+key;
    choices.push({choice:{display,postcode,uprn},address,collections:visits});
  }
  return choices;
}
const select=(pc:string,id:string)=>teignbridgeOptions(pc).find(o=>o.choice.uprn===id);
export const teignbridgeRounds:BinAdapter={
  async lookupAddresses(pc){return teignbridgeOptions(pc).map(r=>r.choice);},
  async lookupSelection(pc,id){
    const r=select(pc,id);
    return r?{address:r.address,collections:r.collections}:null;
  },
  async getCollections({postcode,uprn}){return select(postcode,uprn)?.collections??[];},
};
