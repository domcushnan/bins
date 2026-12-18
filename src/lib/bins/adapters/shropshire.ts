/** Read only the responses produced by the council's public property picker.
 * The diary download schedules evening reminders, not collections. */
import { publicForm } from './_public-form';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { inferFrequency, normalisePostcode } from '../parsing';
import { collectionDateKey, londonDateKey } from '../collection-time';

const GSS_CODE = 'E06000051';
const BASE = 'https://bins.shropshire.gov.uk';
export interface ShropshireProperty {
  id?: string | number;
  uprn?: string | number;
  name?: string;
  postcode?: string;
}

export interface ShropshireSchedule {
  originalScheduledDate?: string;
  currentScheduledDate?: string;
}

export interface ShropshireService {
  serviceName?: string;
  taskTypeName?: string;
  scheduleDescription?: string;
  serviceSchedules?: ShropshireSchedule[];
}

function binTypeFor(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/recycl/i.test(name)) return 'recycling';
  if (/general|refuse|residual|rubbish/i.test(name)) return 'general';
  return 'other';
}

/** Shropshire: grey general bin, purple recycling bin (plus blue paper bag), green garden bin. */
function colourFor(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'grey';
    case 'recycling': return 'purple';
    case 'garden': return 'green';
    default: return 'unknown';
  }
}

/** A platform timestamp ("2026-12-28T00:00:00+00:00") as a London calendar day. */
function londonDay(stamp: string): string | null {
  if (!collectionDateKey(stamp)) return null;
  const d = new Date(stamp);
  if (Number.isNaN(d.getTime())) return null;
  return londonDateKey(d);
}

export function shropshireServicesToCollections(
  services: ShropshireService[],
  now: Date = new Date(),
): BinCollection[] {
  const today = londonDateKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const s of services) {
    const name = (s.serviceName || s.taskTypeName || '').trim();
    const bin_type = binTypeFor(name);
    for (const sch of s.serviceSchedules ?? []) {
      const stamp = sch.currentScheduledDate || sch.originalScheduledDate;
      const date = stamp ? londonDay(stamp) : null;
      if (!date || date < today) continue;
      const key = `${date}:${bin_type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        bin_type,
        date,
        colour: colourFor(bin_type),
        frequency: inferFrequency(s.scheduleDescription ?? ''),
        notes: name || undefined,
        dateSource:'council',
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

type RecordDate={
  uprn?:string|number; service?:string; actual_scheduled_date?:string;
  actual_scheduled_day?:string; previously_expected_date?:string;
};
const compact=(s:string)=>s.toUpperCase().replace(/\s/g,'');
const nameKey=(s:string)=>compact(s).replace(/,/g,'');

export function shropshireOffers(rows:ShropshireProperty[],postcode:string,labels:string[]){
  const offered=new Map<string,{choice:BinAddress;index:number;property:string}>();
  const seen=new Set<string>();
  for(const row of rows){
    const id=String(row.id??'');
    const name=row.name?.trim();
    if(!/^\d{1,16}$/.test(id)||!name||compact(row.postcode??'')!==compact(postcode)) continue;
    const matches=labels.map((s,i)=>({key:nameKey(s),i})).filter(({key})=>
      key===nameKey(name)||key===nameKey(name+postcode));
    if(matches.length!==1) continue;
    if(seen.has(id)){offered.delete(id);continue;}
    seen.add(id);
    offered.set(id,{choice:{postcode,uprn:id,display:name},index:matches[0].i,property:String(row.uprn??'')});
  }
  return [...offered.values()];
}

// A calendar is optional. Only supplement a verified service card when the
// calendar belongs to the same UPRN and agrees with that service's next date.
export function shropshireCalendar(cards:BinCollection[],property:string,records:RecordDate[],now=new Date()){
  if(!property||!records.length||records.some(r=>String(r.uprn)!==property)) return cards;
  const today=londonDateKey(now);
  const events=new Map(cards.map(c=>[c.date+c.bin_type,c]));
  for(const card of cards){
    const upcoming=records.filter(r=>r.service===card.notes).map(r=>{
      const date=londonDay(r.actual_scheduled_date??'');
      if(!date||date<today) return null;
      const day=new Date(date).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'}).toLowerCase();
      if(day!==r.actual_scheduled_day?.toLowerCase()) return null;
      return date;
    }).filter((d):d is string=>!!d).sort();
    if(upcoming[0]!==card.date) continue;
    for(const date of upcoming){
      const key=date+card.bin_type;
      if(!events.has(key)) events.set(key,{...card,date,dateSource:'calendar'});
    }
  }
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(raw:string,id?:string){
  const postcode=normalisePostcode(raw);
  return publicForm(BASE+'/recycling-rubbish/property-search',async(page,step)=>{
    step('postcode');
    const field='#propertySearchAddress';
    const button='p.property-address-box[role=button]';
    const responseFor=(path:string)=>page.waitForResponse(r=>
      r.url()===BASE+'/api/'+path && r.request().method()==='POST');
    // Allow a slow first load. Log only counts and fixed categories on
    // failure, never addresses, URLs, page text or session information.
    const faults=new Set<string>();
    page.on('pageerror',e=>faults.add(e instanceof TypeError?'type':'script'));
    page.on('requestfailed',r=>{
      if(r.resourceType()==='script') faults.add('script-load');
    });
    try{
      await page.waitForSelector(field,{visible:true,timeout:20000});
    }catch(error){
      const state=await page.evaluate(()=>({
        ready:document.readyState,
        title:document.title==='Microsite'?'expected':'other',
        scripts:document.scripts.length,
        inputs:document.querySelectorAll('input').length,
        buttons:document.querySelectorAll('button').length,
        fields:document.querySelectorAll('#propertySearchAddress').length,
        challenge:/captcha|verify you are human|access denied|security verification/i.test(document.body.innerText),
        appError:/application error|client.side exception|something went wrong/i.test(document.body.innerText),
      })).catch(()=>null);
      console.warn('Shropshire picker readiness',JSON.stringify(state),[...faults].join(','));
      throw error;
    }
    await page.type(field,postcode);
    step('search');
    const [search]=await Promise.all([responseFor('getPropertySearch'),
      page.keyboard.press('Enter')]);
    if(!search.ok()) throw new Error('Property search unavailable');
    const rows=(await search.json()).data;
    if(!Array.isArray(rows)) throw new Error('Unexpected address response');
    if(!rows.length) return {offers:[],selection:null};
    step('addresses');
    await page.waitForSelector(button,{visible:true});
    const buttons=await page.$$(button);
    const labels=await page.$$eval(button,els=>els.map(e=>e.textContent??''));
    const choices=shropshireOffers(rows,postcode,labels);
    if(!choices.length) throw new Error('No matching choices');
    const offers=choices.map(r=>r.choice);
    const chosen=choices.find(r=>r.choice.uprn===id);
    if(!chosen) return {offers,selection:null};
    step('calendar');
    const [res]=await Promise.all([responseFor('getCollectionDays'),buttons[chosen.index].click()]);
    if(!res.ok()) throw new Error('Property page unavailable');
    const {propertyInfo:info,activeServices}=await res.json();
    if(String(info?.id)!==id||compact(info.postCode??'')!==compact(postcode)||
       nameKey(info.name??'')!==nameKey(chosen.choice.display)||!Array.isArray(activeServices))
      throw new Error('Property mismatch');
    const cards=shropshireServicesToCollections(activeServices);
    const selection={address:chosen.choice.display,collections:cards};
    const view=await page.waitForSelector('button::-p-text(View Collection Calendar)',{visible:true,timeout:3000}).catch(()=>null);
    if(view&&cards.length&&chosen.property){
      const [calendar]=await Promise.all([responseFor('getCalendarData'),view.click()]);
      if(!calendar.ok()) throw new Error('Calendar unavailable');
      const data=(await calendar.json()).data;
      const group=Array.isArray(data)?data.find(x=>String(x.uprn)===chosen.property):null;
      if(Array.isArray(group?.records)) selection.collections=shropshireCalendar(cards,chosen.property,group.records);
    }
    return {offers,selection};
  });
}

export const shropshireAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};
export { GSS_CODE as SHROPSHIRE_GSS_CODE };
