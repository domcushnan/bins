import type {BinAdapter} from './base';
import type {BinCollection} from '../types';
import {londonDateKey} from '../collection-time';

type Code='E08000023'|'E07000090'|'E06000017';
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const dayMs=86400000;
const anchor=Date.parse('2026-12-07'); // Havant North rubbish week
// https://www.havant.gov.uk/media/12164/download?inline
// https://www.rutland.gov.uk/bins-waste-recycling/christmas-waste
const shared:Record<string,string>={
  '2026-12-28':'2026-12-29','2026-12-29':'2026-12-30','2026-12-30':'2026-12-31',
  '2026-12-31':'2027-01-02','2027-01-01':'2027-01-04','2027-01-04':'2027-01-05',
  '2027-01-05':'2027-01-06','2027-01-06':'2027-01-07','2027-01-07':'2027-01-08',
  '2027-01-08':'2027-01-09',
};
const changes:Record<Code,Record<string,string>>={
  // South Tyneside council notice 32055 and matching Friday property feed.
  E08000023:{'2026-12-25':'2026-12-28','2027-01-01':'2027-01-04'},
  E07000090:{...shared,'2026-12-25':'2026-12-28'},
  E06000017:{...shared,'2026-12-21':'2026-12-19','2026-12-22':'2026-12-21',
    '2026-12-23':'2026-12-22','2026-12-24':'2026-12-23','2026-12-25':'2026-12-24'},
};

// These councils publish the holiday moves by normal weekday. Neither
// assigns a household to a weekday in the downloadable calendars.
export function roundOptions(code:Code,postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const week=Math.floor((Date.parse(today)-anchor)/(7*dayMs));
  const south=code==='E08000023';
  const havant=code==='E07000090';
  const result=[];
  for(const [i,day] of weekdays.entries()){
    if(south && i===0) continue; // Tuesday to Friday kerbside rounds
    for(const parity of [0,1]){
      const visits:BinCollection[]=[];
      let previous='';
      for(let w=week-2;w<=week+7;w++){
        const normal=new Date(anchor+(7*w+i)*dayMs).toISOString().slice(0,10);
        if(normal>'2027-12-17') break; // Await the next festive notice.
        const date=changes[code][normal]??normal;
        const waste=Math.abs(w%2)===parity;
        if(date<today){
          const stamp=new Date(date).toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'});
          const bin=south?(waste?'Grey household bin':'Blue recycling bin'):havant?(waste?'Rubbish':'Recycling'):(waste?'Black waste':'Grey recycling');
          previous=bin+' on '+stamp;
          continue;
        }
        if(visits.length===6) break;
        visits.push({date,bin_type:waste?'general':'recycling',frequency:'fortnightly',
          colour:south?(waste?'grey':'blue'):havant?'unknown':waste?'black':'grey',dateSource:date===normal?'estimate':'holiday'});
      }
      if(!previous || !visits.length) continue;
      for(const food of south?[false]:havant?[false,true]:[true]){
        const collections:BinCollection[]=[];
        for(const visit of visits){
          collections.push(visit);
          if(food) collections.push({date:visit.date,bin_type:'food',colour:'unknown',
            frequency:'weekly',dateSource:visit.dateSource});
        }
        const display=day+' · '+previous+(havant && food?' · With food waste':'');
        const uprn=[code,postcode.toUpperCase().replace(/\s/g,''),i,parity,food?'food':'bins'].join('-');
        const area=havant?(parity===0?'North':'South')+' calendar · ':'';
        const address=area+day+' · '+(food?'including food waste':'rubbish and recycling');
        result.push({choice:{postcode,uprn,display},address,collections});
      }
    }
  }
  return result;
}

export function alternatingRounds(code:Code):BinAdapter{
  const selected=(pc:string,id:string)=>roundOptions(code,pc).find(r=>r.choice.uprn===id);
  return {
    async lookupAddresses(pc){return roundOptions(code,pc).map(r=>r.choice);},
    async lookupSelection(pc,id){
      const row=selected(pc,id);
      return row?{address:row.address,collections:row.collections}:null;
    },
    async getCollections({postcode,uprn}){return selected(postcode,uprn)?.collections??[];},
  };
}
