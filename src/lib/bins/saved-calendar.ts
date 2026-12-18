import {z} from 'zod';
import {collectionDateKey,londonDateKey} from './collection-time';

export type Answer =
 | {kind:'choice';notice?:string;unavailable:string[];options:{label:string;ticket:string}[];streetTicket?:string}
 | {kind:'wait';ticket:string;seconds:number}
 | {kind:'error';message:string;seconds?:number}
 | {kind:'calendar';source:string;level:string;confidence:string;scope:string;checked:string|null;
    notes:string[];visits:{date:string;label:string;partial:boolean;subscription:boolean}[]};

const calendar=z.object({
  council:z.object({id:z.string()}),property_id:z.string().min(3),
  address_match:z.literal('exact'),provisional:z.literal(false).optional(),
  evidence_granularity:z.enum(['property','round','street','postcode','area']),
  date_confidence:z.enum(['published_calendar','next_collection_only','council_projection']),
  date_completeness:z.enum(['full_horizon','limited_horizon','next_only','weekday_only']),
  source_url:z.string().url(),retrieved_at:z.string().nullish(),refresh_due_at:z.string().nullish(),
  notes:z.union([z.string(),z.array(z.string())]).nullish(),
  collections:z.array(z.object({
    name:z.string().min(1),dates:z.array(z.string()).max(366),
    dates_complete:z.boolean(),subscription_required:z.boolean().optional(),schedule:z.string().nullish(),
  })).max(100),
});

// No recurrence expansion, inferred bin colours, calendar export or generic cutoff.
export function readCalendar(value:unknown,code:string,property:string|undefined,now:Date):Answer {
  const result=calendar.safeParse(value);
  const unavailable:Answer={kind:'error',message:'No exact household calendar could be confirmed.'};
  if(!result.success)return unavailable;
  const data=result.data;
  if(data.council.id!==code || (property && data.property_id!==property))return unavailable;
  const source=new URL(data.source_url);
  if(source.protocol!=='https:'||source.username||source.password)return unavailable;
  const today=londonDateKey(now);
  const notes=typeof data.notes==='string'?[data.notes]:[...(data.notes??[])];
  const checked=data.retrieved_at?Date.parse(data.retrieved_at):NaN;
  if(checked>now.getTime()+60000 || now.getTime()-checked>45*86400000)return unavailable;
  if(!Number.isFinite(checked))notes.push('The original check time is unknown.');
  else if(!data.refresh_due_at||!(Date.parse(data.refresh_due_at)>now.getTime()))
    notes.push('This saved calendar may need updating.');
  const visits=data.collections.flatMap(c=>{
    const days=[...new Set(c.dates)].filter(d=>collectionDateKey(d)===d && d>=today);
    if(!days.length)notes.push(c.name+' — no upcoming date supplied.'+(c.schedule?' '+c.schedule:''));
    return days.map(date=>({date,label:c.name,partial:!c.dates_complete,subscription:c.subscription_required===true}));
  }).sort((a,b)=>a.date.localeCompare(b.date));
  if(!visits.length)return {kind:'error',message:'No upcoming dates were supplied for this property.'};
  return {kind:'calendar',source:source.href,level:data.evidence_granularity,confidence:data.date_confidence,
    scope:data.date_completeness,checked:Number.isFinite(checked)?londonDateKey(new Date(checked)):null,notes,visits};
}
