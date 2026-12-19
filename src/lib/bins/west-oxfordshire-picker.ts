import {westOxfordshireOptions} from './adapters/west-oxfordshire-rounds';
import type {BinAddress} from './types';

// https://www.ducklingtonparishcouncil.gov.uk/bins---recycling
// The parish page says Thursdays. Its older PDF cannot establish a
// current rotation. A postcode sector alone also includes parts of Witney.
export function ducklingtonDay(code:string,pc:string,parish?:string){
  if(code==='E07000181' && parish==='E04008282' && /^OX297[A-Z]{2}$/.test(pc.replace(/\s/g,'').toUpperCase())){
    return 'Thursday' as const;
  }
}

export function westPicker(pc:string,addresses:BinAddress[],selection:string|undefined,now:Date){
  const choices=new Set(addresses.map(a=>a.uprn));
  const rounds=westOxfordshireOptions(pc,now).filter(r=>choices.has(r.choice.uprn));
  const dayOf=(id:string)=>id.split('-').at(-1)?.slice(0,-1)??'';
  const days=[...new Set(rounds.map(r=>dayOf(r.choice.uprn)))];
  const suggested=addresses[0]?.suggestedWeekday;
  const candidate=selection??suggested??'';
  const pair=rounds.filter(r=>dayOf(r.choice.uprn)===candidate);
  const ids=pair.length===2?new Set(pair.map(r=>r.choice.uprn)):null;
  const food=pair.map(r=>r.collections.filter(c=>c.bin_type==='food').map(c=>c.date));
  const common=ids && food[0].join()===food[1].join()?food[0]:[];
  return {days,ids,day:ids?candidate:'',suggested,food:common};
}
