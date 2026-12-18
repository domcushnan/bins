import {createHash} from 'node:crypto';
import type {BinCollection} from '../types';
import {checkRateLimit} from '../rate-limit';
import {londonDateKey} from '../collection-time';
import {parseIpswichSchedule,parseIpswichSections,parseIpswichStreetList} from './ipswich';
import source from '../ipswich-suggestions.json';

const homes:Record<string,string[]>=JSON.parse(source.buildings);
const url='https://app.ipswich.gov.uk/bin-collection/';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,24);
export function ipswichHomes(postcode:string){
  if(!Object.hasOwn(homes,postcode))return [];
  return homes[postcode].map(name=>({postcode,display:name+', '+postcode,uprn:'ip-'+hash(postcode+':'+name)}));
}

// Share requests across homes, including different streets on one calendar.
function cached<T>(read:(key:string)=>Promise<T>){
  const entries=new Map<string,{until:number,task:Promise<T>}>();
  return (key:string)=>{
    const hit=entries.get(key);
    if(hit && hit.until>Date.now())return hit;
    if(entries.size>=256)entries.delete(entries.keys().next().value!);
    const entry={until:Date.now()+3600000,task:read(key)};
    entries.set(key,entry);
    entry.task.catch(()=>{if(entries.get(key)===entry)entries.delete(key);});
    return entry;
  };
}
let resume=0;
async function request(path:string,body?:URLSearchParams){
  if(Date.now()<resume || !checkRateLimit('ipswich-street',24,60000).allowed)throw Error('Ipswich paused');
  const r=await fetch(url+path,{method:body?'POST':'GET',body,redirect:'manual',cache:'no-store',
    signal:AbortSignal.timeout(9000)});
  if(!r.ok && !(body && [302,303].includes(r.status))){
    const delay=r.headers.get('retry-after');
    const until=delay && /^\d+$/.test(delay)?Date.now()+Number(delay)*1000:Date.parse(delay??'');
    if(delay || [401,403,429,503].includes(r.status))resume=Math.max(resume,until||0,Date.now()+3600000);
    throw Error('Ipswich unavailable');
  }
  return r;
}
const directory=cached(async()=>{
  const names=parseIpswichStreetList(await (await request('')).text());
  if(!names.length)throw Error('No directory');
  return names;
});
const sections=cached(async(street:string)=>{
  const names=(await directory('').task).filter(s=>s.toLowerCase()===street.toLowerCase());
  if(names.length!==1)return [];
  const r=await request('',new URLSearchParams({'street-name':names[0],'submit-button':''}));
  if(r.ok){
    const rows=parseIpswichSections(await r.text());
    // A section list requires an explicit choice even if only one link parsed.
    return rows.map(row=>({...row,split:true}));
  }
  const target=new URL(r.headers.get('location')??'',url);
  if(target.origin!==new URL(url).origin || !/^\/bin-collection\/weeks\/\d+$/.test(target.pathname))return [];
  return [{path:target.pathname.slice(new URL(url).pathname.length),label:street,split:false}];
});
const calendar=cached<BinCollection[]>(async path=>{
  if(!/^weeks\/\d+$/.test(path))throw Error('Invalid calendar');
  const rows=parseIpswichSchedule(await (await request(path)).text());
  if(!rows.length || rows.some(x=>x.bin_type==='other'))throw Error('Unknown calendar');
  return rows.map(x=>({...x,dateSource:'council' as const,frequency:'unknown' as const}));
});
async function options(postcode:string,id:string){
  const home=ipswichHomes(postcode).find(h=>h.uprn===id);
  if(!home)return [];
  const street=home.display.split(',')[0].split(' ').slice(1).join(' ');
  const rows=await sections(street).task;
  return rows.map(({path,label,split})=>({path,choice:{postcode,
    display:split?home.display+' · '+label:home.display,
    uprn:id+(split?'-part-':'-all-')+hash(path+':'+label)}}));
}
export async function ipswichChoices(postcode:string,id:string){
  return (await options(postcode,id)).map(x=>x.choice);
}
export async function ipswichDates(postcode:string,id:string,display:string){
  const home=/^(ip-[a-f0-9]{24})-(?:part|all)-[a-f0-9]{24}$/.exec(id)?.[1];
  if(!home)return null;
  const match=(await options(postcode,home)).find(x=>x.choice.uprn===id && x.choice.display===display);
  if(!match)return null;
  const hit=calendar(match.path);
  const rows=await hit.task;
  const today=londonDateKey(new Date());
  return {collections:rows.filter(x=>x.date>=today),cached_at:new Date(hit.until-3600000).toISOString(),
    expires_at:new Date(hit.until).toISOString()};
}

// Leave the retired nearby-street search disabled. Honour any change to the plan.
export function homePlan(record:unknown){
  if(!record || typeof record!=='object')return false;
  const r=record as Record<string,unknown>;
  return r.gss_code==='E07000202' && r.active===false && r.adapter_type==='custom' &&
    r.scrape_status==='error' && r.notes==='Works from a home connection but the council site does not answer Vercel; inactive, no workaround.';
}
