import {createHash} from 'node:crypto';
import wightLabels from '../../../../public/wight-open.json';
import wightChecks from '../wight-checked.json';
import {yarmouthHolidays} from './yarmouth-holidays';
import {southHamsHolidays} from './south-hams-holidays';
import {enfieldHolidays} from './enfield-holidays';
import {walsallHolidays} from './walsall-holidays';
import {deanEnd,deanHolidays} from './dean-holidays';
import {westOxfordshireRounds} from './west-oxfordshire-rounds';
import {teignbridgeRounds} from './teignbridge-rounds';
import {uplands,uplandsHomes} from './uplands';
import {cotswoldHolidays,cotswoldEnd} from './cotswold-holidays';
import {northleachEnd,northleachPostcode} from './northleach';
import {rbkcGarden} from './rbkc-garden';
import {standardAdapter,lastStandardDay} from './standard-weeks';
import {preston,prestonEnd} from './preston';
import {fylde,fyldeEnd} from './fylde';
import {derbyshireChristmas,derbyshireEnd} from './north-east-derbyshire';
import {bucksEnd,bucksFestive} from './bucks-festive';
import {antrimChecked,antrimStored} from './antrim-checked';
import {shropshireChecked,shropshireStored} from './shropshire-checked';
import {blackburnStored} from './blackburn-rounds';
import {ipswichFestive,ipswichPlan} from './ipswich-festive';
import {newryPrintedAdapter} from './newry-calendars';
import {residentCode,residentInfo,type ResidentCode} from '../resident-rounds';
import type {BinAdapter} from './base';
import type {BinCollection} from '../types';
import {londonDateKey} from '../collection-time';

type Code=ResidentCode|'E08000023'|'E07000090'|'E06000017'|'E06000046';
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
// https://westbridgfordwire.com/christmas-and-new-year-bin-collections-2026-in-nottingham-and-nottinghamshire/
const early={
  '2026-12-21':'2026-12-19','2026-12-22':'2026-12-21','2026-12-23':'2026-12-22',
  '2026-12-24':'2026-12-23','2026-12-25':'2026-12-24','2027-01-01':'2027-01-02',
};
const changes:Record<Code,Record<string,string>>={
  // https://www.iow.gov.uk/article/4954/Christmas-2026-waste-and-recycling-wrapped-up
  E06000046:{'2026-12-25':'2026-12-27','2027-01-01':'2027-01-02'},
  E07000172:early,E07000173:early,
  E07000171:{
    '2026-12-25':'2026-12-29','2026-12-28':'2026-12-30','2026-12-29':'2026-12-31',
    '2026-12-30':'2027-01-02','2026-12-31':'2027-01-04','2027-01-01':'2027-01-05',
    '2027-01-04':'2027-01-06','2027-01-05':'2027-01-07','2027-01-06':'2027-01-08',
    '2027-01-07':'2027-01-09','2027-01-08':'2027-01-11','2027-01-11':'2027-01-12',
    '2027-01-12':'2027-01-13','2027-01-13':'2027-01-14','2027-01-14':'2027-01-15',
    '2027-01-15':'2027-01-16',
  },
  // https://silver-synthesizer-mkdz.squarespace.com/news/newcastle-christmas-bin-collections-2026
  E08000021:{'2026-12-25':'2026-12-27','2027-01-01':'2027-01-02'},
  // South Tyneside council notice 32055 and matching Friday property feed.
  E08000023:{'2026-12-25':'2026-12-28','2027-01-01':'2027-01-04'},
  E07000090:{...shared,'2026-12-25':'2026-12-28'},
  E06000017:{...shared,'2026-12-21':'2026-12-19','2026-12-22':'2026-12-21',
    '2026-12-23':'2026-12-22','2026-12-24':'2026-12-23','2026-12-25':'2026-12-24'},
};

// Only use an offline picker, never a submission-capable property adapter.
export function residentAdapter(code:string,row:unknown,postcode?:string){
  if(code==='E07000044' && row===null && postcode && londonDateKey(new Date())<='2027-01-16'){
    return southHamsHolidays;
  }
  if(code==='E07000117' && row===null && postcode && londonDateKey(new Date())<=lastStandardDay)return standardAdapter(code);
  if(!row||typeof row!=='object') return null;
  const plan=row as Record<string,unknown>;
  if(plan.gss_code!==code) return null;
  if(code==='E07000181'){
    return plan.active===false && plan.adapter_type==='planned' && plan.scrape_status==='planned' &&
      plan.last_scraped===null && plan.last_success===null &&
      plan.notes==='Lookup is a Salesforce Experience Cloud enquiry form that needs a browser; no adapter yet.' &&
      londonDateKey(new Date())<='2027-03-31' ? westOxfordshireRounds:null;
  }
  if(code==='E07000045'){
    return plan.active===false && plan.adapter_type==='custom' && plan.scrape_status==='error' &&
      plan.last_scraped===null && plan.last_success===null &&
      plan.notes==='Works from a home connection but the council site returns 403 to Vercel; inactive, no workaround.' &&
      londonDateKey(new Date())<='2027-03-31' ? teignbridgeRounds:null;
  }
  if(code==='W06000011'){
    return plan.active===false && plan.adapter_type==='custom' && plan.scrape_status==='error' &&
      typeof plan.notes==='string' && plan.notes.startsWith('Blocked (Dec 2026): the old www1 recycling search is gone;') &&
      postcode && uplandsHomes(postcode).length ? uplands:null;
  }
  if(code==='E07000145'){
    return plan.active===false && plan.adapter_type==='planned' && plan.scrape_status==='error' &&
      plan.last_success===null && plan.last_scraped===null &&
      plan.notes==='Council site and lookup are behind a Cloudflare challenge; no adapter.' &&
      londonDateKey(new Date())<='2027-01-02' ? yarmouthHolidays:null;
  }
  if(code==='E09000010'){
    return plan.active===true && plan.adapter_type==='planned' && plan.scrape_status==='planned' &&
      plan.last_success===null && plan.notes===null &&
      londonDateKey(new Date())<='2027-01-09' ? enfieldHolidays:null;
  }
  if(code==='E08000030'){
    return plan.active===false && plan.adapter_type==='custom' && plan.scrape_status==='error' &&
      typeof plan.notes==='string' && plan.notes.includes('18 Dec 2026: switched off because the probe postcode') &&
      londonDateKey(new Date())<='2027-01-15' ? walsallHolidays:null;
  }
  if(code==='E07000080'){
    return plan.active===false && plan.adapter_type==='playwright' && plan.scrape_status==='planned' &&
      plan.last_success===null && plan.last_scraped===null &&
      plan.notes==='Browser-driven enquiry flow that very likely saves a record at the council; untested from Vercel. Left off.' &&
      londonDateKey(new Date())<=deanEnd ? deanHolidays:null;
  }
  if(code==='E07000079'){
    return plan.active===false && plan.adapter_type==='playwright' && plan.scrape_status==='planned' &&
      plan.last_success===null && plan.last_scraped===null && postcode &&
      plan.notes==='Browser-driven enquiry flow that very likely saves a record at the council; untested from Vercel. Left off.' &&
      londonDateKey(new Date())<=(northleachPostcode(postcode)?northleachEnd:cotswoldEnd) ? cotswoldHolidays:null;
  }
  if(code==='E06000046'){
    return plan.active===true && plan.adapter_type==='playwright' && plan.scrape_status==='planned' &&
      plan.last_success===null && plan.notes==='Blazor Server app (SignalR) — requires browser automation (Playwright).' &&
      londonDateKey(new Date())<='2027-03-25' ? alternatingRounds(code):null;
  }
  if(code==='E09000020'){
    return plan.active===true && plan.adapter_type==='custom' && plan.scrape_status==='planned' &&
      plan.last_success===null && plan.notes==='OFFLINE: Cyber-attack from November 2025 has taken all online services down. Website redirects to incident notice. Adapter returns empty results until service is restored.' &&
      londonDateKey(new Date())<='2027-03-31' ? rbkcGarden:null;
  }
  if(code==='E07000137' || code==='E06000006' || code==='E07000117'){
    return plan.active===false && plan.adapter_type==='planned' && plan.last_success===null &&
      plan.scrape_status===(code==='E07000117'?'planned':'error') &&
      londonDateKey(new Date())<=lastStandardDay ? standardAdapter(code):null;
  }
  if(code==='E07000123'){
    return plan.active===false && plan.adapter_type==='planned' && plan.scrape_status==='error' &&
      plan.last_success===null && plan.base_url==='https://selfservice.preston.gov.uk' &&
      londonDateKey(new Date())<=prestonEnd ? preston:null;
  }
  if(code==='E07000119'){
    return plan.active===false && plan.adapter_type==='planned' && plan.scrape_status==='planned' &&
      plan.last_success===null && plan.last_scraped===null &&
      plan.notes==='Waste portal needs an account and registered property; no anonymous lookup.' &&
      londonDateKey(new Date())<=fyldeEnd ? fylde:null;
  }
  if(code==='E07000038'){
    return plan.active===false && plan.adapter_type==='planned' && plan.scrape_status==='error' &&
      plan.last_success===null && plan.last_scraped===null &&
      plan.notes==='Council site is behind a Cloudflare challenge; no adapter.' &&
      londonDateKey(new Date())<=derbyshireEnd ? derbyshireChristmas:null;
  }
  if(code==='E06000060'){
    // The guest sign-in remains unavailable. Only use the public timetable.
    return plan.active===false && plan.adapter_type==='planned' && plan.scrape_status==='error' &&
      plan.last_success===null && plan.last_scraped===null &&
      plan.notes==='Bin days only available after a reCAPTCHA guest sign-in; no workaround.' &&
      londonDateKey(new Date())<=bucksEnd ? bucksFestive:null;
  }
  if(code==='E06000051'){
    return plan.active===true && postcode && shropshireChecked(postcode).length ? shropshireStored:null;
  }
  if(code==='E06000008'){
    return plan.active===false && plan.adapter_type==='custom' && plan.scrape_status==='error' &&
      plan.last_success===null && plan.last_scraped===null && londonDateKey(new Date())<='2027-05-31' &&
      plan.notes==='Works from a home connection but the council site refuses connections from Vercel; inactive, no workaround.'
      ? blackburnStored:null;
  }
  if(code==='E07000202')return ipswichPlan(plan) && londonDateKey(new Date())<='2027-01-14'?ipswichFestive:null;
  if(code==='N09000008'){
    return plan.active===true && plan.adapter_type==='custom' && plan.scrape_status==='planned' &&
      postcode && antrimChecked(postcode).length ? antrimStored:null;
  }
  if(code==='N09000010'){
    return plan.active===false && plan.adapter_type==='custom' && plan.scrape_status==='planned' &&
      plan.last_success===null && plan.last_scraped==='2026-05-24T19:39:54.64+00:00' &&
      plan.notes==='BLOCKED: JS-rendered postcode form only, no PDF or API — requires reverse-engineering form endpoint'
      ? newryPrintedAdapter : null;
  }
  if(!residentCode(code)) return null;
  const allowed=code==='E07000171'
    ? plan.active===false && plan.adapter_type==='planned' && plan.scrape_status==='planned' &&
      plan.last_success===null && plan.last_scraped===null && plan.base_url==='https://api.eu.recollect.net' &&
      plan.notes==='ReCollect address endpoint answers 401; adapter held back pending a decision.'
    : plan.active===true && plan.adapter_type==='custom';
  return allowed?alternatingRounds(code):null;
}

export function roundOptions(code:Code,postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const week=Math.floor((Date.parse(today)-anchor)/(7*dayMs));
  const info=residentInfo(code);
  const south=code==='E08000023';
  const island=code==='E06000046';
  const havant=code==='E07000090';
  // Use a single matched round only for the exact open address. The weekly
  // caddy was absent from the property result and remains an estimate.
  const check=island && today>='2026-12-18' && Object.hasOwn(wightChecks,postcode)
    ? wightChecks[postcode as keyof typeof wightChecks]:null;
  const result=[];
  for(const [i,day] of weekdays.entries()){
    if((south || code==='E08000021') && i===0) continue; // Tuesday to Friday kerbside rounds
    for(const parity of [0,1]){
      const matched=check && check.day===i && check.parity===parity && today<=check.until ? check:null;
      const visits:BinCollection[]=[];
      let previous='';
      for(let w=week-2;w<=week+(matched?8:7);w++){
        const normal=new Date(anchor+(7*w+i)*dayMs).toISOString().slice(0,10);
        if(normal>(info||island?'2027-03-25':'2027-12-17')) break; // Await the next festive notice.
        const date=changes[code][normal]??normal;
        const waste=Math.abs(w%2)===parity;
        if(date<today){
          const stamp=new Date(date).toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'});
          const bin=info?(waste?info.general:info.recycling):south?(waste?'Grey household bin':'Blue recycling bin'):island?(waste?'General waste':'Green recycling'):havant?(waste?'Rubbish':'Recycling'):(waste?'Black waste':'Grey recycling');
          previous=bin+' on '+stamp;
          continue;
        }
        if(visits.length===(matched?8:6)) break;
        visits.push({date,bin_type:waste?'general':'recycling',frequency:'fortnightly',
          colour:info?(waste?info.waste:info.mixed):south?(waste?'grey':'blue'):island?(waste?'unknown':'green'):havant?'unknown':waste?'black':'grey',dateSource:island||date===normal?'estimate':'holiday'});
      }
      if(!previous || !visits.length) continue;
      for(const food of (info||south)?[false]:havant?[false,true]:[true]){
        const collections:BinCollection[]=[];
        for(const visit of visits){
          collections.push(visit);
          if(food) collections.push({date:visit.date,bin_type:'food',colour:'unknown',
            frequency:'weekly',dateSource:visit.dateSource});
        }
        if(matched){
          const labels=wightLabels[postcode as keyof typeof wightLabels].filter(label=>
            createHash('sha256').update(postcode+'/'+label).digest('hex').slice(0,24)===matched.key);
          const checked=collections.filter(c=>c.date<=matched.until).map(c=>
            c.bin_type==='food'?c:{...c,dateSource:'calendar' as const});
          if(labels.length===1 && checked.length){
            const display=labels[0]+', '+postcode;
            result.unshift({choice:{postcode,display,uprn:'iow26-home-'+matched.key},address:display,collections:checked});
          }
          collections.splice(12); // Manual options keep their six-week horizon.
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
