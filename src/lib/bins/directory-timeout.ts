import type {BinAdapter} from './adapters/base';
import type {BinAddress,BinSchedule} from './types';
import {cacheTtlMs,londonDateKey,scheduleDates} from './collection-time';

import seed from './directory-seed.json';
import {WRITES_ON_LOOKUP} from './health/write-on-lookup';
import {isMapArea} from './map-codes';

// Restricted to reviewed direct pickers. The public directory snapshot
// contains no addresses or configuration. A successful live read updates
// this worker even after the bootstrap snapshot expires. Never extend a
// check on a timeout, or fall back after observing a disable or missing row.
// The directory's adapter_type can be a historic placeholder. Require
// the reviewed value AND a live, active row to renew each individual check.
const eligible=new Map<string,string>(seed.active.map(code=>[code,'custom']));
for(const [code,type] of Object.entries(seed.otherTypes))eligible.set(code,type);
const checks=new Map<string,number>();
const week=7*86400000;
function direct(code:string){
  return eligible.has(code) && !Object.hasOwn(WRITES_ON_LOOKUP,code) && !isMapArea(code);
}
export function directoryDeadline(code:string,now=Date.now()){
  if(!direct(code))return;
  const checked=checks.get(code)??Date.parse(seed.checkedAt);
  if(now>=checked && now-checked<week)return AbortSignal.timeout(3000);
}

type DirectoryRead={status:number;error:unknown;data:unknown};
export function rememberDirectory(code:string,response:DirectoryRead,now=Date.now()){
  if(!direct(code)||!response.status)return;
  const row=response.data as Record<string,unknown>|null;
  const current=response.status===200 && !response.error && row?.gss_code===code &&
    row.active===true && row.adapter_type===eligible.get(code) && row.scrape_status==='live';
  checks.set(code,current?now:-Infinity);
}

export function timedOut(signal:AbortSignal|undefined,response:DirectoryRead){
  return !!signal?.aborted && response.status===0 && !!response.error && !response.data;
}

// Per-process only. Coalesce simultaneous lookups and never retain failures.
function shortCache<T>(ttl:number){
  const entries=new Map<string,{expires:number;task:Promise<T>}>();
  return (key:string,load:()=>Promise<T>,valid:(value:T)=>boolean)=>{
    const now=Date.now();
    for(const [id,row] of entries)if(row.expires<=now)entries.delete(id);
    const hit=entries.get(key);
    if(hit)return hit.task;
    if(entries.size>=100)entries.delete(entries.keys().next().value!);
    const task=load();
    entries.set(key,{expires:now+ttl,task});
    function forget(){if(entries.get(key)?.task===task)entries.delete(key);}
    void task.then(value=>{if(!valid(value))forget();},forget);
    return task;
  };
}
const lists=shortCache<BinAddress[]>(30*60_000);
const schedules=shortCache<BinSchedule|null>(60*60_000);

export function offeredRows(adapter:BinAdapter,code:string,postcode:string){
  return lists(code+':'+postcode,async()=>{
    if(code!=='E08000009')return adapter.lookupAddresses(postcode);
    // Address and schedule requests can land on separate workers. Share
    // only the parsed public picker, never form HTML, cookies or a choice.
    const {unstable_cache}=await import('next/cache');
    const bucket=Math.floor(Date.now()/1_800_000);
    return unstable_cache(async()=>{
      const rows=await adapter.lookupAddresses(postcode);
      if(!rows.length)throw new Error('No Trafford choices available');
      return rows;
    },['trafford-choices-v1',postcode,String(bucket)],{revalidate:1800})();
  },rows=>rows.length>0);
}

export async function matchedSchedule(adapter:BinAdapter,code:string,council:string,choice:BinAddress,calendar:boolean){
  if(adapter.externalOnly||!choice.uprn)return null;
  const now=new Date();
  const key=JSON.stringify([code,choice.postcode,choice.uprn,choice.display,calendar,londonDateKey(now)]);
  return schedules(key,async()=>{
    // On separate workers a second postcode search could launch a whole
    // extra browser. Reuse the form's own selection check where available.
    let selected=choice;
    let collections;
    if(adapter.lookupOffered){
      collections=await adapter.lookupOffered(choice);
    }else{
      const rows=await offeredRows(adapter,code,choice.postcode);
      const matches=rows.filter(row=>row.uprn===choice.uprn);
      selected=matches[0];
      if(matches.length!==1 || selected.display!==choice.display || selected.postcode!==choice.postcode)return null;
      collections=code==='E08000009'
        ? (await import('./adapters/trafford')).cachedTraffordDates(rows,selected,now)
        : await adapter.getCollections(selected);
    }
    if(!collections?.length)return null;
    const result:BinSchedule={gss_code:code,council,address:selected.display,uprn:selected.uprn,
      postcode:selected.postcode,...scheduleDates(code,collections),cached_at:now.toISOString(),
      expires_at:new Date(now.getTime()+cacheTtlMs(collections,now)).toISOString()};
    return code==='E08000009' && calendar
      ? (await import('./trafford-calendar')).withTraffordCalendar(result,choice.postcode)
      : result;
  },result=>!!result && (code!=='E08000009'||!calendar||!!result.provider));
}
