import {brightonSchema,brightonSearch} from '@/lib/bins/binable';
import {brightonPublic,brightonCooldown} from '@/lib/bins/adapters/brighton-public';
import {storedOnly} from '@/lib/bins/stored-only';
import {lookupPostcode} from '@/lib/bins/postcodes';
import {checkRateLimit} from '@/lib/bins/rate-limit';
import {londonDateKey} from '@/lib/bins/collection-time';
import {createHmac,randomBytes} from 'node:crypto';

export const maxDuration=60;
const salt=randomBytes(32);
const cache=new Map<string,{at:number,task:ReturnType<typeof brightonPublic>}>();
let busy=false;
const answer=(status:number,body:unknown={},retry=0)=>Response.json(body,{status,headers:{
  'Cache-Control':'private, no-store',...(retry?{'Retry-After':String(retry)}:{})
}});

export async function POST(req:Request){
  if(!req.headers.get('content-type')?.startsWith('application/json')||
    Number(req.headers.get('content-length'))>1024)return answer(400);
  const body=await req.json().catch(()=>null);
  const search=brightonSearch.safeParse(body);
  if(search.success){
    const pc=search.data.postcode.replace(/\s/g,'').replace(/(.{3})$/,' $1');
    if(storedOnly(search.data.code,pc))return answer(400);
    const retry=brightonCooldown();
    if(retry||busy)return answer(429,{},retry||15);
    const budget=checkRateLimit('brighton-public',4,60000);
    if(!budget.allowed)return answer(429,{},budget.retryAfterSeconds);
    busy=true;
    try{
      const area=await lookupPostcode(pc);
      if(area.status==='unavailable')return answer(503);
      if(area.status!=='found'||area.match.gss_code!==search.data.code)return answer(400);
      // A transient postcode picker. Never cache the council directory.
      return answer(200,{homes:await brightonPublic(pc)});
    }catch{
      const delay=brightonCooldown();
      return delay?answer(429,{},delay):answer(503);
    }finally{busy=false;}
  }
  const data=brightonSchema.safeParse(body);
  if(!data.success || data.data.code!=='E06000043')return answer(400);
  const {code,postcode,houseNumber,street}=data.data;
  const pc=postcode.replace(/\s/g,'').replace(/(.{3})$/,' $1');
  if(storedOnly(code,pc))return answer(400);
  const key=createHmac('sha256',salt).update(JSON.stringify([pc,houseNumber,street]).toLowerCase()).digest('hex');
  const now=Date.now();
  for(const [id,e] of cache)if(now>=e.at+3600000)cache.delete(id);
  let entry=cache.get(key);
  try{
    if(!entry){
      const retry=brightonCooldown();
      if(retry)return answer(429,{},retry);
      if(busy)return answer(429,{},15);
      const budget=checkRateLimit('brighton-public',4,60000);
      if(!budget.allowed)return answer(429,{},budget.retryAfterSeconds);
      const area=await lookupPostcode(pc);
      if(area.status==='unavailable')return answer(503);
      if(area.status!=='found'||area.match.gss_code!==code)return answer(400);
      entry=cache.get(key);
      if(!entry){
        if(busy)return answer(429,{},15);
        busy=true;
        const task=brightonPublic(pc,houseNumber,street).finally(()=>{busy=false;});
        entry={task,at:Date.now()};
        cache.set(key,entry);
        task.catch(()=>cache.delete(key));
      }
    }
    const rows=await entry.task;
    const today=londonDateKey(new Date());
    const collections=rows.filter(r=>r.date>=today);
    if(!collections.length){cache.delete(key);return answer(404);}
    return answer(200,{collections,cached_at:new Date(entry.at).toISOString(),
      expires_at:new Date(entry.at+3600000).toISOString()});
  }catch{const retry=brightonCooldown();return retry?answer(429,{},retry):answer(503);}
}
