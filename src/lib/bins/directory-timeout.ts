import type {BinAdapter} from './adapters/base';
import type {BinAddress,BinSchedule} from './types';
import {cacheTtlMs,londonDateKey} from './collection-time';

// Last active in the public directory on 18 Dec. Limit this compatibility
// window to a week. Missing records, inactive flags and HTTP errors are
// never timeouts. Stored-only routes take priority in both handlers.
export function directoryDeadline(code:string,now=Date.now()){
  if(['E08000009','S12000034','S12000020','E06000050'].includes(code) &&
    now>=Date.parse('2026-12-18T11:02Z') && now<Date.parse('2026-12-25T00:44Z'))
    return AbortSignal.timeout(3000);
}

export function timedOut(signal:AbortSignal|undefined,response:{status:number;error:unknown;data:unknown}){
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
  const rows=await offeredRows(adapter,code,choice.postcode);
  const matches=rows.filter(row=>row.uprn===choice.uprn);
  const selected=matches[0];
  if(matches.length!==1 || selected.display!==choice.display || selected.postcode!==choice.postcode)return null;
  const now=new Date();
  const key=JSON.stringify([code,selected,calendar,londonDateKey(now)]);
  return schedules(key,async()=>{
    const collections=code==='E08000009'
      ? (await import('./adapters/trafford')).cachedTraffordDates(rows,selected,now)
      : await adapter.getCollections(selected);
    if(!collections?.length)return null;
    const result:BinSchedule={gss_code:code,council,address:selected.display,uprn:selected.uprn,
      postcode:selected.postcode,collections,cached_at:now.toISOString(),
      expires_at:new Date(now.getTime()+cacheTtlMs(collections,now)).toISOString()};
    return code==='E08000009' && calendar
      ? (await import('./trafford-calendar')).withTraffordCalendar(result,choice.postcode)
      : result;
  },result=>!!result && (code!=='E08000009'||!calendar||!!result.provider));
}
