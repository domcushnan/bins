import {fyldeCalendar} from './fylde-calendar';
import {edinburghKerbside} from './edinburgh-kerbside';
import {z} from 'zod';
import {collectionDateKey,londonDateKey,daysBetween} from './collection-time';
import type {BinCollection} from './types';

import {cities,southBucksTown,codes,binableArea,brightonArea,petworthPostcode,billingshurstPostcode} from './binable-areas';
const field = z.string().trim().regex(/^[\p{L}\d][\p{L}\d .’'&-]*$/u);
const addressFields = z.object({
  code:z.enum(codes),
  postcode:z.string().trim().toUpperCase().regex(/^(FY|HP|MK|SL|EN|NG|NE|S|NR|CV|BN|EH|SO|PO|GU|RH)\d{1,2} ?\d[A-Z]{2}$/),
  street:field.max(90).regex(/\p{L}/u),houseNumber:field.max(15).regex(/^\d+[a-zA-Z]?$/),
});
export const requestSchema=addressFields.extend({consent:z.literal(true)}).strict().refine(v=>binableArea(v.code,v.postcode));
const brightonAddress=addressFields.extend({code:z.literal('E06000043')}).strict();
export const brightonSchema=z.union([brightonAddress,brightonAddress.extend({
  houseNumber:z.string().regex(/^Flat [1-9]\d{0,3}[a-z]?$/i),
  street:z.string().regex(/^[a-z0-9][a-z0-9 .’'&-]{0,74}, [a-z0-9][a-z0-9 .’'&-]{0,74}$/i),
})]).refine(v=>brightonArea(v.code,v.postcode));
export const brightonSearch=addressFields.pick({postcode:true}).extend({
  code:z.literal('E06000043'),findHomes:z.literal(true),
}).strict().refine(v=>brightonArea(v.code,v.postcode));

export function payload(input:z.infer<typeof requestSchema>){
  const zip=input.postcode.replace(' ','');
  const city=input.code==='E07000119'?'Lytham St Annes':
    input.code==='E07000225' && billingshurstPostcode(zip)?'Billingshurst':
    input.code==='E07000225' && petworthPostcode(zip)?'Petworth':cities[input.code];
  if(input.code==='E06000060')return {city:southBucksTown(zip)??(zip.startsWith('MK18')?'Buckingham':'Aylesbury'),
    country:'GB',zip,street:input.street,houseNumber:input.houseNumber};
  return {city,country:'GB',zip,
    street:input.street,houseNumber:input.houseNumber};
}

const reply=z.object({
  address:z.object({city:z.string(),country:z.string(),zip:z.string(),street:z.string(),houseNumber:z.string()}),
  provider:z.object({name:z.string()}),
  collections:z.record(z.string(),z.object({dates:z.array(z.string()).max(500)})),
});
const eastleighNotes:Record<string,string>={
  bio:'Food waste',residualWaste:'Black household bin',
  reusableMaterials:'Green recycling bin and black glass box',
  hedgeTreeTrimming:'Garden waste (subscribers only)',
};
const chichesterNotes:Record<string,string>={
  bio:'Food waste',residualWaste:'Black general waste bin',
  reusableMaterials:'Burgundy recycling bin',
  hedgeTreeTrimming:'Garden waste (subscribers only)',
};

export function binableEvents(raw:unknown,expected:ReturnType<typeof payload>,now=new Date()){
  const result=reply.safeParse(raw);
  if(!result.success)return [];
  const {address,collections}=result.data;
  const nottingham=expected.city===cities.E06000018;
  const edinburgh=expected.city==='Edinburgh';
  const eastleigh=expected.city==='Eastleigh';
  const chichester=expected.city==='Chichester'||
    (expected.city==='Billingshurst' && billingshurstPostcode(expected.zip))||
    (expected.city==='Petworth' && petworthPostcode(expected.zip));
  const enfield=expected.city==='Enfield';
  const town=southBucksTown(expected.zip);
  const south=expected.city==='Amersham'||expected.city==='High Wycombe'||expected.city==='Marlow';
  const bucks=south||expected.city==='Buckingham'||expected.city==='Aylesbury';
  if(south ? town!==expected.city : !!town)return [];
  if(bucks && !binableArea('E06000060',expected.zip))return [];
  const fylde=expected.city==='Lytham St Annes';
  if(fylde){
    const areas=/^Bartec Collective \(([^()]+)\)$/.exec(result.data.provider.name)?.[1].split(',').map(name=>name.trim());
    if(!binableArea('E07000119',expected.zip) || !areas?.includes('Fylde'))return [];
  }
  const source=fylde?'Bartec Collective':bucks?'Buckinghamshire Council':enfield?'Enfield Council':chichester?'Chichester District Council':eastleigh?'Eastleigh Borough Council':edinburgh?'The City of Edinburgh Council':expected.city==='Brighton'?'Brighton & Hove City Council':expected.city==='Sheffield'?'Sheffield':expected.city==='Norwich'?'Norwich':
    expected.city==='Nuneaton'?'Nuneaton':'ReCollect';
  if((enfield||bucks) && result.data.provider.name!==source)return [];
  if(!result.data.provider.name.startsWith(source+' ') && result.data.provider.name!==source)return [];
  for(const k of Object.keys(expected) as (keyof typeof expected)[]){
    if(address[k].trim().toLowerCase()!==expected[k].toLowerCase())return [];
  }
  const today=londonDateKey(now);
  const events:BinCollection[]=[];
  // Only an entirely historical service can be ignored. Malformed dates
  // must still fail closed. Keep the New Year pair check on mapped rows.
  const expired=(date:string)=>collectionDateKey(date)===date && date<today;
  if(fylde)return fyldeCalendar(collections,today);
  // Chichester uses one burgundy recycling bin. Only fold a paper entry into
  // mixed recycling when the source lists both on the same day.
  if(chichester){
    const recycling=new Set(collections.reusableMaterials?.dates);
    if(collections.paper?.dates.some(d=>!expired(d) && !recycling.has(d)))return [];
  }
  // South Buckinghamshire has separate containers. Only combine them on shared dates.
  const paperDays=new Set(south?collections.paper?.dates:[]);
  const mixedDays=new Set(south?collections.reusableMaterials?.dates:[]);
  // Brighton reports one recycling visit on shared dates.
  const brighton=source==='Brighton & Hove City Council';
  const mixed=brighton ? new Set(collections.reusableMaterials?.dates) : null;
  for(const [key,group] of Object.entries(collections)){
    if(!group.dates.length)continue;
    // Enfield's bio entry does not identify food vs paid garden waste.
    // Do not infer a subscription or show a caddy from an ambiguous label.
    if(enfield && (key==='bio'||key==='hedgeTreeTrimming'))continue;
    if(chichester && key==='paper')continue;
    if(bucks){
      // Buckinghamshire lists weekly food. During the separately
      // published garden suspension the organic visit can only be food.
      // Outside it, retain the provider's ambiguity. Never infer a week.
      // https://www.buckinghamshire.gov.uk/waste/christmas-collections/
      // The south feed also reports "toxic". Its contents are unknown.
      // Never turn this into a household hazardous-waste collection.
      if(south && key==='toxic')continue;
      if(!(south && key==='paper') && !['bio','residualWaste','reusableMaterials'].includes(key)){
        if(group.dates.every(expired))continue;
        return [];
      }
      for(const date of new Set(group.dates)){
        if(collectionDateKey(date)!==date || daysBetween(today,date)>1096)return [];
        if(date<today)continue;
        if(['2026-12-25','2026-12-28','2027-01-01'].includes(date))return [];
        if(key==='paper' && mixedDays.has(date))continue;
        const bin_type=key==='residualWaste'?'general':key==='reusableMaterials'||key==='paper'?'recycling':
          date>='2026-12-14' && date<='2027-01-22'?'food':'other';
        const notes=bin_type==='other'?'Organic waste (type unconfirmed)':
          key==='paper'?'Paper and card':south && key==='reusableMaterials' && !paperDays.has(date)?'Mixed recycling':undefined;
        const colour=bin_type==='other'?'unknown':!south?'green':bin_type==='food'?'brown':
          key==='reusableMaterials'?'blue':'black';
        events.push({date,bin_type,colour,bucksArea:south?'south':'north',
          ...(notes?{notes}:{}),
          dateSource:'calendar',frequency:'unknown'});
      }
      continue;
    }
    const notes=enfield?(key==='residualWaste'?'Black or grey lid · Rubbish':'Blue lid · Recycling')+' · Binable':
      chichester?chichesterNotes[key]:eastleigh?eastleighNotes[key]:(edinburgh || brighton) && key==='bio'?'Organic waste (type unconfirmed)':
      brighton && key==='paper'?'Paper recycling':undefined;
    const bin_type=(edinburgh || brighton) && key==='bio'?'other':brighton && key==='paper'?'recycling':key==='residualWaste'?'general':key==='reusableMaterials'?'recycling':
      key==='hedgeTreeTrimming' && (chichester||eastleigh||source==='Nuneaton'||source==='Sheffield'||expected.city===cities.E08000021)?'garden':
      key==='bio' && (chichester||eastleigh||source==='Norwich')?'food':
      key==='paper' && source==='Sheffield'?'recycling':null;
    // Do not silently discard another active stream we haven't mapped.
    if(!bin_type){
      if(group.dates.every(expired))continue;
      return [];
    }
    const colour=enfield?(bin_type==='recycling'?'blue':'unknown'):
      chichester?(bin_type==='general'?'black':bin_type==='recycling'?'burgundy':bin_type==='garden'?'green':'grey'):
      eastleigh?(bin_type==='general'?'black':bin_type==='recycling'?'green':bin_type==='food'?'brown':bin_type==='garden'?'green':'unknown'):
      nottingham?(bin_type==='general'?'green':'brown'):
      source==='Sheffield'?(bin_type==='garden'?'green':key==='paper'?'blue':bin_type==='general'?'black':'brown'):
      source==='Nuneaton'?(bin_type==='garden'?'green':bin_type==='general'?'black':'brown'):'unknown';
    for(const date of new Set(group.dates)){
      if(collectionDateKey(date)!==date||daysBetween(today,date)>1096)return [];
      // Holiday dates may be nominal. Do not shift a single date without
      // a confirmed normal weekday or present it as a household check.
      if(enfield && date>='2026-12-25' && date<='2027-01-09')continue;
      if(key==='paper' && mixed?.has(date))continue;
      // https://www.chichester.gov.uk/article/25610/Countdown-to-Christmas
      if(chichester && bin_type==='garden' && date>'2026-12-18' && date<'2027-01-04')continue;
      // Garden collections pause 19 Dec–3 Jan. During this window the
      // organic service is food, independently checked on 19 December.
      // https://theshingle.co.uk/city/christmas-bin-collections-brighton-hove-2026/
      if(brighton && key==='bio' && date>='2026-12-19' && date<='2027-01-03'){
        if(date>=today)events.push({date,bin_type:'food',notes:'Food waste',colour,dateSource:'calendar',frequency:'unknown'});
        continue;
      }
      // https://www.edinburgh.gov.uk/festivedates
      // Omit cancelled Fridays without losing independent services. A wheelie
      // bin has a two-day window and city-centre boxes follow another schedule.
      if(edinburgh && (date==='2026-12-25'||date==='2027-01-01'))continue;
      // Keep yesterday only for determining whether today's service is disputed.
      const paired=nottingham && today==='2027-01-02' && date==='2027-01-01' && group.dates.includes(today);
      if(date>=today || paired)events.push({...(notes?{notes}:{}),date,bin_type,colour,dateSource:'calendar',frequency:'unknown'});
    }
  }
  return (edinburgh?edinburghKerbside(address.street,events):events).sort((a,b)=>a.date.localeCompare(b.date));
}
