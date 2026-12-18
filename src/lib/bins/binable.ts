import {z} from 'zod';
import {collectionDateKey,londonDateKey} from './collection-time';
import type {BinCollection} from './types';

export const cities = {E06000018:'Nottingham',E08000021:'Newcastle upon Tyne'};
const field = z.string().trim().regex(/^[\p{L}\d][\p{L}\d .’'&-]*$/u);
export const requestSchema = z.object({
  consent:z.literal(true), code:z.enum(['E06000018','E08000021']),
  postcode:z.string().trim().toUpperCase().regex(/^(NG|NE)\d{1,2} ?\d[A-Z]{2}$/),
  street:field.max(90).regex(/\p{L}/u),houseNumber:field.max(15).regex(/^\d+[a-zA-Z]?$/),
}).strict();

export function payload(input:z.infer<typeof requestSchema>){
  return {city:cities[input.code],country:'GB',zip:input.postcode.replace(' ',''),
    street:input.street,houseNumber:input.houseNumber};
}

const reply=z.object({
  address:z.object({city:z.string(),country:z.string(),zip:z.string(),street:z.string(),houseNumber:z.string()}),
  provider:z.object({name:z.string().regex(/^ReCollect(?: |$)/)}),
  collections:z.record(z.string(),z.object({dates:z.array(z.string()).max(500)})),
});
export function binableEvents(raw:unknown,expected:ReturnType<typeof payload>,now=new Date()){
  const result=reply.safeParse(raw);
  if(!result.success)return [];
  const {address,collections}=result.data;
  for(const k of Object.keys(expected) as (keyof typeof expected)[]){
    if(address[k].trim().toLowerCase()!==expected[k].toLowerCase())return [];
  }
  const today=londonDateKey(now);
  const events:BinCollection[]=[];
  for(const [key,group] of Object.entries(collections)){
    if(!group.dates.length)continue;
    const bin_type=key==='residualWaste'?'general':key==='reusableMaterials'?'recycling':
      key==='hedgeTreeTrimming' && expected.city===cities.E08000021?'garden':null;
    // Do not silently discard another active stream we haven't mapped.
    if(!bin_type)return [];
    for(const date of new Set(group.dates)){
      if(collectionDateKey(date)!==date)return [];
      if(date>=today)events.push({date,bin_type,colour:'unknown',dateSource:'calendar',frequency:'unknown'});
    }
  }
  return events.sort((a,b)=>a.date.localeCompare(b.date));
}
