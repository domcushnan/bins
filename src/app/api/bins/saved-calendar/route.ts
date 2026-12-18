import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {checkRateLimit,clientKey} from '@/lib/bins/rate-limit';
import {storedOnly} from '@/lib/bins/stored-only';
import {readCalendar,type Answer} from '@/lib/bins/saved-calendar';

export const maxDuration=30;
const input=z.object({
  code:z.string().regex(/^[ENSW]\d{8}$/),postcode:z.string().regex(/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/),
  consent:z.literal(true),ticket:z.string().min(40).max(2048).optional(),
  street:z.string().trim().min(1).max(120).optional(),property:z.string().trim().min(1).max(120).optional(),
}).strict();
const choices=z.object({
  council:z.object({id:z.string()}),required_input:z.string(),candidates_source:z.string().optional(),
  source_notice:z.object({detail:z.string(),problem:z.string()}).nullish(),
  candidates:z.array(z.object({id:z.string().min(1).max(256),label:z.string()})).max(500).default([]),
  unavailable_candidates:z.array(z.object({label:z.string()})).nullish(),
});
type Step={code:string;postcode:string;until:number;key:string;property?:string;job?:string;after?:number};

// Short-lived encrypted receipts bind the postcode, offered choice and job.
// No caller-supplied provider URL, property identifier or job ID is accepted.
function key(token:string){return createHash('sha256').update('bins-saved-v1:'+token).digest();}
function seal(step:Step,token:string){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key(token),iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(step)),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64url');
}
function open(ticket:string,token:string):Step{
  const b=Buffer.from(ticket,'base64url');
  const cipher=createDecipheriv('aes-256-gcm',key(token),b.subarray(0,12));
  cipher.setAuthTag(b.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]).toString());
}
function answer(data:Answer,status=200){
  const headers=new Headers({'Cache-Control':'private, no-store'});
  if('seconds' in data && data.seconds)headers.set('Retry-After',String(data.seconds));
  return Response.json(data,{status,headers});
}
function fail(message:string,status=400,seconds?:number){return answer({kind:'error',message,seconds},status);}
let cooldown=0;
function retry(r:Response,min:number){
  const v=r.headers.get('retry-after')??'';
  const duration=/^\d+$/.test(v)?Number(v):Math.ceil((Date.parse(v)-Date.now())/1000);
  return Math.max(min,duration||0);
}
export async function POST(req:Request){
  const token=process.env.WHENISBINS_TOKEN;
  if(!token)return fail('Saved calendars are unavailable.',404);
  if(req.headers.get('origin')!==new URL(req.url).origin || !req.headers.get('content-type')?.startsWith('application/json'))
    return fail('Request rejected.',403);
  const body=input.safeParse(await req.json().catch(()=>null));
  if(!body.success)return fail('Check your postcode and selection.');
  const {postcode,code,ticket,street,property}=body.data;
  if(!process.env.NEXT_PUBLIC_BINS_SCHEDULE_COUNCILS?.split(',').includes(code)||storedOnly(code,postcode))
    return fail('This area is unavailable.',404);
  if(cooldown>Date.now())return fail('The provider has asked us to wait.',429,Math.ceil((cooldown-Date.now())/1000));
  const rate=checkRateLimit('saved:'+clientKey(req.headers),36,60000);
  if(!rate.allowed)return fail('Please wait before checking again.',429,rate.retryAfterSeconds);
  const pc=postcode.slice(0,-3)+' '+postcode.slice(-3);
  async function send(path:string,request?:object,id?:string){
    const response=await fetch('https://whenisbins.com/v1/'+path,{
      method:request?'POST':'GET',body:request?JSON.stringify(request):undefined,
      headers:{'X-Agent':'DomCushnan-Bins',Authorization:'Bearer '+token,
        ...(id?{'Content-Type':'application/json','Idempotency-Key':id}:{})},
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(11000),
    });
    if([429,503].includes(response.status)||(!response.ok && response.headers.has('retry-after'))){
      cooldown=Math.max(cooldown,Date.now()+retry(response,60)*1000);
      throw new Error('Busy');
    }
    return response;
  }
  try{
    if(!ticket){
      if(property||street)return fail('Start with your postcode.');
      const res=await send('addresses?postcode='+encodeURIComponent(pc));
      if(!res.ok)return fail('No address list available.',502);
      const a=choices.parse(await res.json());
      if(a.council.id!==code)return fail('The council does not match this postcode.');
      const notice=a.source_notice?.detail;
      if(['council_site_maintenance','council_not_supported'].includes(a.source_notice?.problem??''))
        return fail(notice||'This checker is not available.');
      const make=(property?:string)=>seal({code,postcode,until:Date.now()+900000,key:randomUUID(),property},token);
      const options=a.required_input==='property_id'&&a.candidates_source==='council'
        ?a.candidates.map(c=>({ticket:make(c.id),label:c.label})):[];
      const streetTicket=a.required_input==='street_and_property'?make():undefined;
      return answer({kind:'choice',options,streetTicket,notice,unavailable:(a.unavailable_candidates??[]).map(v=>v.label)});
    }
    let step:Step;
    try{step=open(ticket,token);}catch{return fail('Select your address again.');}
    if(step.postcode!==postcode||step.code!==code||step.until<Date.now())return fail('Select your address again.');
    if(step.after && Date.now()<step.after)return answer({kind:'wait',ticket,seconds:Math.ceil((step.after-Date.now())/1000)});
    let response:Response;
    if(step.job)response=await send('lookups/'+step.job);
    else{
      if(step.property){
        if(street||property)return fail('Use the selected address only.');
        if(/^p:[a-zA-Z0-9_-]+$/.test(step.property)){
          const saved=await send('schedules/'+step.property.slice(2)+'?view=compact');
          if(saved.ok)return answer(readCalendar(await saved.json(),code,step.property,new Date()));
          if(saved.status!==404 || (await saved.json()).problem!=='no_schedule')return fail('Unable to read the saved schedule.',502);
        }
      }else if(!street||!property)return fail('Enter the street and property.');
      response=await send('lookups',step.property?{postcode:pc,property_id:step.property}:{postcode:pc,street,property},step.key);
    }
    if(!response.ok)return fail('The provider could not complete this check.',502);
    const job=await response.json();
    if(job.council?.id!==code|| (step.job && step.job!==job.id))return fail('The response did not match your request.');
    if(job.status==='done')return answer(readCalendar(job.result,code,step.property,new Date()));
    if(!['queued','running','partial'].includes(job.status)||!z.string().uuid().safeParse(job.id).success)
      return fail('The provider could not confirm a collection calendar.');
    const seconds=retry(response,5);
    return answer({kind:'wait',seconds,ticket:seal({...step,job:job.id,after:Date.now()+seconds*1000},token)});
  }catch{
    if(cooldown>Date.now())return fail('Please wait before checking again.',503,Math.ceil((cooldown-Date.now())/1000));
    return fail('The calendar check could not finish.',502);
  }
}
