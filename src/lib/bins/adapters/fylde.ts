import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';

// https://new.fylde.gov.uk/fylde-council-christmas-2026-arrangements/
// https://new.fylde.gov.uk/resident/bins-recycling-and-rubbish/domestic-waste-and-recycling-policy/
// https://new.fylde.gov.uk/resident/bins-recycling-and-rubbish/food-waste-collections/
// The phase is supplied by the resident. Never infer it from a postcode.
const replacement:Record<string,string>={
  '2026-12-21':'2026-12-19','2026-12-22':'2026-12-21','2026-12-23':'2026-12-22',
  '2026-12-24':'2026-12-23','2026-12-25':'2026-12-24','2027-01-01':'2027-01-02',
};
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const dayMs=86400000;
const origin=Date.parse('2026-12-07');
export const fyldeEnd='2027-03-25'; // Stop before the Easter changes.

export function fyldeChoices(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const current=Math.floor((Date.parse(today)-origin)/(7*dayMs));
  const rows=[];
  for(const [day,weekday] of weekdays.entries()){
    const rounds=[];
    for(let week=current-2;week<=current+7;week++){
      const normal=new Date(origin+(week*7+day)*dayMs).toISOString().slice(0,10);
      if(normal>fyldeEnd)break;
      rounds.push({date:replacement[normal]??normal,parity:Math.abs(week%2)});
    }
    const last=rounds.filter(r=>r.date<today).at(-1);
    const next=rounds.filter(r=>r.date>=today).slice(0,6);
    if(!last || !next.length)continue;
    const when=new Date(last.date).toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'});
    for(const recycling of [false,true])for(const sacks of [false,true])for(const food of [false,true]){
      const parity=recycling?last.parity:1-last.parity;
      const prior=sacks?(recycling?'Sacks and recycling':'Sacks only'):(recycling?'Blue and brown bins':'Grey bin');
      const display=weekday+' · '+prior+' on '+when;
      const uprn=['fy26',day,parity,sacks?'sacks':'bins',food?'food':'standard'].join('-');
      const collections:BinCollection[]=[];
      for(const visit of next){
        const add=(bin_type:BinCollection['bin_type'],colour:string,notes:string,weekly=false)=>{
          collections.push({date:visit.date,bin_type,colour,notes,dateSource:'estimate',
            frequency:weekly?'weekly':'fortnightly'});
        };
        if(sacks)add('general','green','Green refuse sacks',true);
        if(visit.parity===parity){
          if(sacks)add('recycling','unknown','Recycling containers');
          else{
            add('recycling','blue','Blue bin (mixed recycling)');
            add('recycling','brown','Brown bin (paper and card)');
          }
        }else if(!sacks)add('general','grey','Grey bin (general waste)');
        if(food)add('food','unknown','Food caddy',true);
      }
      rows.push({choice:{display,postcode,uprn},collections});
    }
  }
  return rows;
}

export const fylde:BinAdapter={
  async lookupAddresses(pc){return fyldeChoices(pc).map(row=>row.choice);},
  async getCollections({postcode,uprn}){
    return fyldeChoices(postcode).find(row=>row.choice.uprn===uprn)?.collections??[];
  },
};
