import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions} from './printed-options';

// Standard alternate weeks only. https://www.preston.gov.uk/binday
// https://www.preston.gov.uk/article/12115/Food-waste-collection
// https://www.preston.gov.uk/article/8985/Join-Us-Recycle-in-Preston
// No replacement dates inferred from a cancellation or a household sticker.
const skip=new Set(['2026-12-25','2026-12-28','2027-01-01']);
const anchor=Date.parse('2026-12-07');
const dayMs=86400000;
export const prestonEnd='2027-03-25'; // Stop before Good Friday.

export function prestonChoices(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  if(today<'2026-12-18'||today>prestonEnd)return [];
  const week=Math.floor((Date.parse(today)-anchor)/(7*dayMs));
  const rows=[];
  for(const [i,day] of ['Monday','Tuesday','Wednesday','Thursday','Friday'].entries()){
    const rounds=[];
    for(let w=week-4;w<=week+8;w++){
      const date=new Date(anchor+(7*w+i)*dayMs).toISOString().slice(0,10);
      if(date>prestonEnd || skip.has(date))continue;
      rounds.push({date,parity:Math.abs(w%2)});
    }
    const prior=rounds.filter(r=>r.date<today).at(-1);
    const future=rounds.filter(r=>r.date>=today).slice(0,6);
    if(!prior || !future.length)continue;
    const last=new Date(prior.date).toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'long'});
    for(const black of [0,1]){
      const display=day+' · '+(prior.parity===black?'Black bin':'Red and yellow lids')+' on '+last;
      const uprn=['pr26',postcode.replace(/\s/g,''),i,black].join('-');
      const collections:BinCollection[]=[];
      for(const r of future){
        const add=(bin_type:BinCollection['bin_type'],colour:string,notes:string)=>{
          collections.push({date:r.date,bin_type,colour,notes,dateSource:'estimate',
            frequency:bin_type==='food'?'weekly':'fortnightly'});
        };
        if(r.parity===black)add('general','black','Black bin');
        else{
          add('recycling','red','Red lid · Paper and card');
          add('recycling','yellow','Yellow lid · Plastic, cans and glass');
        }
        add('food','silver','Silver food caddy');
      }
      rows.push({choice:{display,postcode,uprn},address:day+' · '+postcode+' · Estimated round',collections});
    }
  }
  return rows;
}

export const preston=printedOptions(prestonChoices);
