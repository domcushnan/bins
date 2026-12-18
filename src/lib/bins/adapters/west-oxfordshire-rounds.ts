import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';

// West Oxfordshire 2026/27 household calendars. Each row lists the
// printed green dates for one reference and grey dates for its partner.
// https://westoxon.gov.uk/media/abcgs5h0/thursday-2.pdf
const dates:Record<string,Record<string,string>>={};
const greenDates=[
  ['Monday1', '2026-12-07 2026-12-21 2027-01-04 2027-01-18 2027-02-01 2027-02-15 2027-03-01 2027-03-15 2027-03-29'],
  ['Monday2', '2026-12-14 2026-12-28 2027-01-11 2027-01-25 2027-02-08 2027-02-22 2027-03-08 2027-03-22'],
  ['Tuesday1', '2026-12-08 2026-12-22 2027-01-05 2027-01-19 2027-02-02 2027-02-16 2027-03-02 2027-03-16 2027-03-30'],
  ['Tuesday2', '2026-12-01 2026-12-15 2026-12-29 2027-01-12 2027-01-26 2027-02-09 2027-02-23 2027-03-09 2027-03-23'],
  ['Wednesday1', '2026-12-09 2026-12-23 2027-01-06 2027-01-20 2027-02-03 2027-02-17 2027-03-03 2027-03-17 2027-03-31'],
  ['Wednesday2', '2026-12-02 2026-12-16 2026-12-30 2027-01-13 2027-01-27 2027-02-10 2027-02-24 2027-03-10 2027-03-24'],
  ['Thursday1', '2026-12-10 2026-12-24 2027-01-07 2027-01-21 2027-02-04 2027-02-18 2027-03-04 2027-03-18'],
  ['Thursday2', '2026-12-03 2026-12-17 2026-12-31 2027-01-14 2027-01-28 2027-02-11 2027-02-25 2027-03-11 2027-03-25'],
  ['Friday1', '2026-12-11 2026-12-25 2027-01-08 2027-01-22 2027-02-05 2027-02-19 2027-03-05 2027-03-19'],
  ['Friday2', '2026-12-04 2026-12-18 2027-01-01 2027-01-15 2027-01-29 2027-02-12 2027-02-26 2027-03-12 2027-03-26'],
];
for(const [key,days] of greenDates){
  const other=key.slice(0,-1)+(key.endsWith('1')?'2':'1');
  dates[key]??={};
  dates[other]??={};
  for(const day of days.split(' ')){
    dates[key][day]='green';
    dates[other][day]='grey';
  }
}

// WODC household posters at https://churchillsarsden.com/bins
// Garden collections restart on Friday 8 January without the Saturday shift.
const changes:Record<string,string>={
  '2026-12-25':'2026-12-28','2026-12-28':'2026-12-29','2026-12-29':'2026-12-30',
  '2026-12-30':'2026-12-31','2026-12-31':'2027-01-02','2027-01-01':'2027-01-04',
  '2027-01-04':'2027-01-05','2027-01-05':'2027-01-06','2027-01-06':'2027-01-07',
  '2027-01-07':'2027-01-08','2027-01-08':'2027-01-09',
};
const label=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
export function westOxfordshireOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const choices=[];
  for(const [key,calendar] of Object.entries(dates)){
    const entries=Object.entries(calendar);
    const visits:BinCollection[]=[];
    let previous='';
    for(const [due,kind] of entries.sort()){
      const date=changes[due]??due;
      if(date<today){
        if(kind==='grey')previous=label.format(new Date(date));
        continue;
      }
      const frequency='unknown' as const;
      if(kind==='green' && due>=today && (due<'2026-12-25'||due>='2027-01-08')){
        visits.push({date:due,dateSource:'calendar',frequency,bin_type:'garden',colour:'green',notes:'Garden waste (subscribers only)'});
      }
      const dateSource:BinCollection['dateSource']=due===date?'calendar':'holiday';
      const common={date,dateSource,frequency,colour:'unknown' as const};
      visits.push({...common,bin_type:'food',notes:'Food waste'});
      visits.push(kind==='grey'?{...common,bin_type:'general',notes:'Grey rubbish bin'}:
        {...common,bin_type:'recycling',notes:'Recycling'});
    }
    if(!visits.length||!previous)continue;
    const address=key.slice(0,-1)+' · Calendar '+key.slice(-1);
    const display=address+' · Grey bin due '+previous;
    const uprn='wo26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+key;
    choices.push({choice:{display,postcode,uprn},address,collections:visits});
  }
  return choices;
}
const select=(pc:string,id:string)=>westOxfordshireOptions(pc).find(o=>o.choice.uprn===id);
export const westOxfordshireRounds:BinAdapter={
  async lookupAddresses(pc){return westOxfordshireOptions(pc).map(r=>r.choice);},
  async lookupSelection(pc,id){
    const r=select(pc,id);
    return r?{address:r.address,collections:r.collections}:null;
  },
  async getCollections({postcode,uprn}){return select(postcode,uprn)?.collections??[];},
};
