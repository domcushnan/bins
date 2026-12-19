import blocks from '../../../../public/city-blocks.json';
import type {BinAdapter} from './base';
import type {BinCollection} from '../types';
import {londonDateKey} from '../collection-time';

export const CITY_CODE='E09000001';
type Service={
  key:string; display:string; days:number[]; instructions:string;
  general:boolean; food:number[]; cutoff?:number;
};
const weekdays=[1,2,3,4,5];
const sixDays=[...weekdays,6];
// https://www.cityoflondon.gov.uk/services/waste-and-recycling/household-waste-and-recycling/your-waste-collection-services
// Six services. A mapped block suggests an estate, but never selects one
// automatically. Chutes and undated communal food bins are omitted.
const services:Service[]=[
  {key:'barbican',display:'Barbican Estate',days:weekdays,general:true,food:weekdays,cutoff:480,
    instructions:'Use the refuse cupboard before 8am. Check any separate arrangements in your block.'},
  {key:'golden',display:'Golden Lane Estate',days:[1,4],general:false,food:[1,4],cutoff:540,
    instructions:'Put recycling sacks and food caddies at the door before 9am. Check local arrangements for rubbish.'},
  {key:'mansell',display:'Mansell Street Estate',days:[2,5],general:false,food:[2,5],cutoff:750,
    instructions:'Put recycling sacks and food caddies at the door before 12:30pm. Check local arrangements for rubbish.'},
  {key:'middlesex',display:'Middlesex Street Estate',days:[2,5],general:false,food:[2,5],cutoff:540,
    instructions:'Put recycling sacks and food caddies at the door before 9am. Check local arrangements for rubbish.'},
  {key:'store',display:'Private flat with a bin store',days:sixDays,general:true,food:[],
    instructions:'Use your bin store. Check the recycling sign, usually on a green-lidded bin. Ask your building manager about food waste arrangements.'},
  {key:'bags',display:'Private flat without a bin store',days:sixDays,general:true,food:[1,3,5],cutoff:1200,
    instructions:'Only put City bags outside between 6pm and 8pm on the dates shown. Double-line food waste. Keep bags indoors if you miss this window.'},
];
// England and Wales, https://www.gov.uk/bank-holidays. The City does not
// collect on bank holidays. Never add a catch-up doorstep collection.
const holidays=new Set(['2026-12-25','2026-12-28','2027-01-01','2027-03-26','2027-03-29',
  '2027-05-03','2027-05-31','2027-08-30','2027-12-27','2027-12-28']);
function id(pc:string,s:Service){
  return 'city-'+pc.toUpperCase().replace(/\s/g,'')+'-'+s.key;
}
// See public/city-blocks.py. Use the same service for every flat in a
// confirmed block without collecting a flat number.
function cityBlock(pc:string){
  const compact=pc.toUpperCase().replace(/\s/g,'');
  const postcode=compact.slice(0,-3)+' '+compact.slice(-3);
  if(!Object.hasOwn(blocks,postcode))return;
  const [name,key]=blocks[postcode as keyof typeof blocks];
  const service=services.find(s=>s.key===key);
  if(!service)return;
  return {...service,display:name+', '+service.display,uprn:'city-block-'+compact+'-'+key};
}
export function cityService(pc:string,choice:string){
  if(choice.startsWith('city-block-')){
    const block=cityBlock(pc);
    return block?.uprn===choice?block:undefined;
  }
  return services.find(s=>id(pc,s)===choice);
}

export function cityDates(pc:string,choice:string,now=new Date()){
  const service=cityService(pc,choice);
  const events:BinCollection[]=[];
  if(!service) return events;
  const citySetting=service.key==='bags'?'street':service.key==='store'?'store':'estate';
  const start=Date.parse(londonDateKey(now));
  for(let i=0;i<21;i++){
    const d=new Date(start+i*86400000);
    const date=d.toISOString().slice(0,10);
    if(date<'2026-12-01'||date>'2027-12-31'||holidays.has(date)||!service.days.includes(d.getUTCDay())) continue;
    for(const bin_type of ['general','recycling','food'] as const){
      if(bin_type==='general'&&!service.general) continue;
      if(bin_type==='food'&&!service.food.includes(d.getUTCDay())) continue;
      const colour=citySetting==='street' && bin_type==='general'?'white':'unknown';
      events.push({date,bin_type,citySetting,dateSource:'estimate',frequency:'unknown',colour,notes:service.instructions});
    }
  }
  return events;
}

function cityChoices(postcode:string){
    const options=services.map(s=>({postcode,display:s.display,uprn:id(postcode,s)}));
    const block=cityBlock(postcode);
    if(block)options.unshift({postcode,display:block.display,uprn:block.uprn});
    return options;
}

export function cityOptions(postcode:string,now=new Date()){
  return cityChoices(postcode).map(choice=>({
    choice,address:choice.display,collections:cityDates(postcode,choice.uprn,now),
  })).filter(row=>row.collections.length>0);
}

export const cityOfLondonAdapter:BinAdapter={
  async lookupAddresses(postcode){return cityChoices(postcode);},
  async lookupSelection(pc,choice){
    const service=cityService(pc,choice);
    return service?{address:service.display,collections:cityDates(pc,choice)}:null;
  },
  async getCollections({postcode,uprn}){return cityDates(postcode,uprn);},
};
