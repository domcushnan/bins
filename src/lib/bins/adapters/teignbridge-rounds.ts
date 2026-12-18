import {createHash} from 'node:crypto';
import homes from '../../../../public/teignbridge-open.json';
import checked from '../teignbridge-checked.json';
import dates from '../teignbridge-rounds.json';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions} from './printed-options';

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
// A calendar match is specific to a single open address. Never infer a
// neighbour's collection from a shared postcode, weekday or street.
export function teignbridgeChoices(postcode:string,now=new Date()){
  const choices=teignbridgeOptions(postcode,now);
  if(!Object.hasOwn(checked,postcode))return choices;
  const pc=postcode as keyof typeof checked;
  const {key,round}=checked[pc];
  const labels=homes[pc].filter(label=>
    createHash('sha256').update(pc+'/'+label).digest('hex').slice(0,24)===key);
  const match=choices.find(o=>o.choice.uprn.endsWith('-'+round));
  if(labels.length!==1 || !match)return choices;
  const display=labels[0]+', '+pc;
  const choice={postcode,display,uprn:'tdc26-home-'+key};
  return [{choice,address:display,collections:match.collections},...choices];
}
export const teignbridgeRounds=printedOptions(teignbridgeChoices);
