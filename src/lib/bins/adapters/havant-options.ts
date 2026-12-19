import type {BinCollection} from '../types';

// https://www.havant.gov.uk/bin-collections/bin-collections-overview
// North and South calendars, page 2. Each key is a printed week commencing,
// not a collection date for a home. The two areas have opposite services
// on every reviewed row. Stop before the next unconfirmed festive period.
const north:Record<string,'general'|'recycling'>={
  '2026-11-30':'recycling',
  '2026-12-07':'general',
  '2026-12-14':'recycling',
  '2026-12-21':'general',
  '2026-12-28':'recycling',
  '2027-01-04':'general',
  '2027-01-11':'recycling',
  '2027-01-18':'general',
  '2027-01-25':'recycling',
  '2027-02-01':'general',
  '2027-02-08':'recycling',
  '2027-02-15':'general',
  '2027-02-22':'recycling',
  '2027-03-01':'general',
  '2027-03-08':'recycling',
  '2027-03-15':'general',
  '2027-03-22':'recycling',
  '2027-03-29':'general',
  '2027-04-05':'recycling',
  '2027-04-12':'general',
  '2027-04-19':'recycling',
  '2027-04-26':'general',
  '2027-05-03':'recycling',
  '2027-05-10':'general',
  '2027-05-17':'recycling',
  '2027-05-24':'general',
  '2027-05-31':'recycling',
  '2027-06-07':'general',
  '2027-06-14':'recycling',
  '2027-06-21':'general',
  '2027-06-28':'recycling',
  '2027-07-05':'general',
  '2027-07-12':'recycling',
  '2027-07-19':'general',
  '2027-07-26':'recycling',
  '2027-08-02':'general',
  '2027-08-09':'recycling',
  '2027-08-16':'general',
  '2027-08-23':'recycling',
  '2027-08-30':'general',
  '2027-09-06':'recycling',
  '2027-09-13':'general',
  '2027-09-20':'recycling',
  '2027-09-27':'general',
  '2027-10-04':'recycling',
  '2027-10-11':'general',
  '2027-10-18':'recycling',
  '2027-10-25':'general',
  '2027-11-01':'recycling',
  '2027-11-08':'general',
  '2027-11-15':'recycling',
  '2027-11-22':'general',
  '2027-11-29':'recycling',
  '2027-12-06':'general',
  '2027-12-13':'recycling',
};
// https://www.havant.gov.uk/media/12164/download?inline
const moves:Record<string,string>={
  '2026-12-25':'2026-12-28',
  '2026-12-28':'2026-12-29','2026-12-29':'2026-12-30','2026-12-30':'2026-12-31',
  '2026-12-31':'2027-01-02','2027-01-01':'2027-01-04','2027-01-04':'2027-01-05',
  '2027-01-05':'2027-01-06','2027-01-06':'2027-01-07','2027-01-07':'2027-01-08',
  '2027-01-08':'2027-01-09',
};

const stamp=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',timeZone:'UTC'});
export function havantOptions(postcode:string,today:string){
  if(today<'2026-12-07'||today>'2027-12-17')return [];
  const options=[];
  const compact=postcode.toUpperCase().replace(/\s/g,'');
  const days=['Monday','Tuesday','Wednesday','Thursday','Friday'];
  for(const [index,day] of days.entries()){
    for(const [side,area] of ['North','South'].entries()){
      let previous='';
      const visits:BinCollection[]=[];
      for(const [week,service] of Object.entries(north)){
        const normal=new Date(Date.parse(week)+index*86400000).toISOString().slice(0,10);
        const date=moves[normal]??normal;
        const waste=(service==='general')===(side===0);
        if(date<today){
          previous=(waste?'Rubbish':'Recycling')+' on '+stamp.format(new Date(date));
          continue;
        }
        visits.push({date,bin_type:waste?'general':'recycling',frequency:'fortnightly',colour:'unknown',
          ...(date===normal?{dateSource:'estimate'}:{dateSource:'holiday',usualDate:normal})});
        if(visits.length===12)break;
      }
      if(!previous||!visits.length)continue;
      for(const food of [false,true]){
        const collections:BinCollection[]=[];
        for(const visit of visits){
          collections.push(visit);
          if(food)collections.push({...visit,bin_type:'food',frequency:'weekly'});
        }
        const display=day+' · '+previous+(food?' · With food waste':'');
        const uprn=['E07000090',compact,index,side,food?'food':'bins'].join('-');
        const address=area+' calendar · '+day+' · '+(food?'including food waste':'rubbish and recycling');
        options.push({choice:{postcode,uprn,display},address,collections});
      }
    }
  }
  return options;
}
