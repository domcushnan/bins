import {withStandardContainers} from '@/lib/bins/containers';
import {nottinghamDates} from '@/lib/bins/nottingham-dates';
import {createHmac,randomBytes} from 'node:crypto';
import {binableEvents,payload,requestSchema} from '@/lib/bins/binable';
import {storedOnly} from '@/lib/bins/stored-only';
import {lookupPostcode} from '@/lib/bins/postcodes';
import {checkRateLimit} from '@/lib/bins/rate-limit';
import {londonDateKey,londonMinutesOfDay} from '@/lib/bins/collection-time';
import type {BinCollection} from '@/lib/bins/types';

const salt=randomBytes(32);
type Entry={created:number,until:number,events:Promise<BinCollection[]|null>};
const cache=new Map<string,Entry>();
let blockedUntil=0;
const answer=(status:number,body:unknown={})=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});

function limited(until:number){
  return Response.json({},{status:429,headers:{'Cache-Control':'private, no-store',
    'Retry-After':String(Math.max(1,Math.ceil((until-Date.now())/1000)))}});
}

async function read(data:ReturnType<typeof payload>){
  const r=await fetch('https://binable.app/api/fetch',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
    signal:AbortSignal.timeout(18000),cache:'no-store',redirect:'error',
  });
  if(!r.ok){
    const retry=r.headers.get('retry-after');
    if(retry||[429,401,403,503].includes(r.status)){
      const until=retry && /^\d+$/.test(retry)?Date.now()+Number(retry)*1000:Date.parse(retry??'');
      blockedUntil=Math.max(blockedUntil,Date.now()+60000,until||0);
    }
    if(r.status===404)return null;
    if(r.status===429 || (r.status===503 && retry))throw new Error('Cooldown');
    throw new Error('Unavailable');
  }
  return binableEvents(await r.json(),data);
}

// Share the postcode check as well as the calendar fetch. Each caller
// constructs its own Response, including when the directory is unavailable.
type Start=Entry | {status:400|503} | {retryAt:number};
const starting=new Map<string,Promise<Start>>();

async function start(key:string,code:string,data:ReturnType<typeof payload>):Promise<Start>{
  if(Date.now()<blockedUntil)return {retryAt:blockedUntil};
  const budget=checkRateLimit('binable-provider',12,60000);
  if(!budget.allowed)return {retryAt:Date.now()+budget.retryAfterSeconds*1000};
  const area=await lookupPostcode(data.zip);
  if(area.status==='unavailable')return {status:503};
  if(area.status!=='found'||area.match.gss_code!==code)return {status:400};
  if(Date.now()<blockedUntil)return {retryAt:blockedUntil};
  cache.delete(key);
  if(cache.size>=250)cache.delete(cache.keys().next().value!);
  const created=Date.now();
  const entry={created,until:created+3600000,events:read(data)};
  cache.set(key,entry);
  entry.events.catch(()=>{if(cache.get(key)===entry)cache.delete(key);});
  return entry;
}

export async function POST(req:Request){
  if(!req.headers.get('content-type')?.startsWith('application/json')||
    Number(req.headers.get('content-length'))>1024)return answer(400);
  const parsed=requestSchema.safeParse(await req.json().catch(()=>null));
  if(!parsed.success||storedOnly(parsed.data.code,parsed.data.postcode))return answer(400);
  const data=payload(parsed.data);
  const key=createHmac('sha256',salt).update(JSON.stringify([parsed.data.code,data]).toLowerCase()).digest('hex');
  try{
    let entry=cache.get(key);
    if(!entry||entry.until<=Date.now()){
      // The user's tab may have received Retry-After on a different
      // instance. A cache-only miss must never start an upstream lookup.
      if(req.headers.get('X-Bins-Cache-Only')==='1')return answer(504);
      let task=starting.get(key);
      if(!task){
        task=start(key,parsed.data.code,data).finally(()=>starting.delete(key));
        starting.set(key,task);
      }
      const result=await task;
      if('retryAt' in result)return limited(result.retryAt);
      if('status' in result)return answer(result.status);
      entry=result;
    }
    const events=await entry.events;
    if(events===null)return answer(404);
    if(!events.length){
      // A 200 with no usable events may be temporary. Hold a short miss
      // without extending it on each read or caching raw address data.
      entry.until=Math.min(entry.until,Date.now()+300000);
      return answer(404);
    }
    // Next-only feeds can roll forward overnight. If a service runs out
    // today, let the next household lookup refresh it at London midnight.
    // Retain longer feeds, including Nottingham's disputed New Year pair.
    const checkedDay=londonDateKey(new Date(entry.created));
    // Recycling can mean paper only, mixed only or both on a shared date.
    // A later visit for a different container cannot extend this one.
    const service=(e:BinCollection)=>JSON.stringify([e.bin_type,e.colour,e.notes]);
    const hasLater=new Set(events.filter(e=>e.date>checkedDay).map(service));
    if(events.some(e=>e.date===checkedDay && !hasLater.has(service(e)))){
      const midnight=Date.parse(checkedDay)+86400000;
      entry.until=Math.min(entry.until,midnight-londonMinutesOfDay(new Date(midnight))*60000);
    }
    const today=londonDateKey(new Date());
    const result=parsed.data.code==='E06000018'?nottinghamDates(events,today):
      {collections:events.filter(e=>e.date>=today)};
    if(!result.collections.length && !result.newYearConflict)return answer(404);
    const {collections}=withStandardContainers({gss_code:parsed.data.code,collections:result.collections});
    return answer(200,{...result,collections,cached_at:new Date(entry.created).toISOString(),expires_at:new Date(entry.until).toISOString()});
  }catch(e){return e instanceof Error && e.message==='Cooldown'?limited(blockedUntil):answer(503);}
}
