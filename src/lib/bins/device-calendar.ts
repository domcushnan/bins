import {blackpoolGardenPause} from './blackpool-garden';
import {gatesheadVisits} from './gateshead-holidays';
import {checkThursdays} from './edinburgh-thursdays';
import {matchesSharedVisits} from './bolsover';
import {stocktonDate} from './stockton-holidays';
import {bostonEvent,paperWindow} from './boston-holidays';
import {midSussexGardenPause} from '@/lib/bins/festive-shifts';
import {exeterGardenPause} from './exeter-garden';
import {fulhamDate} from './fulham-holidays';
import {nottinghamDates} from './nottingham-dates';
import {hasMapLabels,numberedArea} from '@/lib/bins/map-codes';
import {z} from 'zod';
import {isMapArea} from './map-codes';
import {amershamPostcode,binableArea,brightonArea,cities} from './binable-areas';
import {collectionDateKey,londonDateKey,daysBetween} from './collection-time';
import type {BinSchedule} from './types';

const copy=z.object({
  retrieved_at:z.iso.datetime().optional(),
  bolsoverCalendar:z.enum(['A','B','shared']).optional(),
  rotherCopy:z.literal(true).optional(),
  provider:z.literal('binable').optional(),gss_code:z.string(),postcode:z.string().regex(/^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/),
  council:z.string().min(1).max(120),uprn:z.string().max(16),
  address:z.string().min(1).max(140),cached_at:z.iso.datetime(),expires_at:z.iso.datetime(),
  collectionWindows:z.array(z.object({
    first:z.literal(paperWindow.first),second:z.literal(paperWindow.second),
    // Upgrade previously saved Boston copies without changing the dates.
    services:z.tuple([z.union([z.literal('Purple bin · Paper and card'),z.literal(paperWindow.services[0])])])
      .transform(()=>[paperWindow.services[0]]),
  })).length(1).optional(),
  newYearConflict:z.array(z.enum(['general','recycling'])).min(1).max(2).optional(),
  collections:z.array(z.object({
    usualDate:z.iso.date().optional(),
    date:z.string().refine(d=>collectionDateKey(d)===d),
    colour:z.string().max(42),notes:z.string().max(140).optional(),
    bin_type:z.enum(['general','recycling','food','garden','glass','other']),
    collectionTimes:z.array(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d–(?:[01]\d|2[0-3]):[0-5]\d$/)).max(24).optional(),
    frequency:z.enum(['unknown','weekly','fortnightly']),dateSource:z.enum(['calendar','holiday','council']),
  })).min(1).max(2000),
});
export const DEVICE_KEY='bins:binable:home:1';
export const lifetime=86400000;

// Receipt of a cached response does not renew the source check.
export function olderProviderCalendar(s:BinSchedule,now:Date){
  return !!s.retrieved_at && s.uprn.startsWith('pm-') && !s.rotherCopy && !s.stored &&
    !s.stale && now.getTime()-Date.parse(s.cached_at)>=lifetime;
}

export function readCopy(raw:string|null,now=new Date()):BinSchedule|null{
  if(!raw || raw.length>300000)return null;
  try{
    const s=copy.parse(JSON.parse(raw));
    if(s.bolsoverCalendar && (s.gss_code!=='E07000033'||s.provider))return null;
    if(s.rotherCopy && (s.gss_code!=='E07000064' || s.provider))return null;
    const age=now.getTime()-Date.parse(s.cached_at);
    if(age<0||age>=lifetime)return null;
    const today=londonDateKey(now);
    if(s.collections.some(c=>daysBetween(today,c.date)>1096))return null;
    const visits=s.gss_code==='E08000037'?gatesheadVisits(s.collections):s.collections;
    const collections=visits.filter(c=>c.date>=today &&
      !(s.gss_code==='E06000009' && c.bin_type==='garden' && blackpoolGardenPause(c.date)));
    if(!collections.length)return null;
    if(s.bolsoverCalendar==='shared' && !matchesSharedVisits(collections,today))return null;
    if(s.newYearConflict && (s.provider!=='binable'||s.gss_code!=='E06000018'))return null;
    if(s.gss_code==='E07000228' && collections.some(c=>c.bin_type==='garden' && midSussexGardenPause(c.date)))return null;
    if(s.gss_code==='E07000041' && collections.some(c=>c.bin_type==='garden' && exeterGardenPause(c.date)))return null;
    if(s.collectionWindows && (s.gss_code!=='E07000136'||s.provider))return null;
    if(s.gss_code==='E07000136' && s.collections.some(c=>bostonEvent(c)!==c))return null;
    if(s.gss_code==='E06000004' && s.collections.some(c=>stocktonDate(c.date)!==c.date))return null;
    if(s.collections.some(c=>c.usualDate && (s.gss_code!=='E09000013'||c.dateSource!=='holiday'||
      c.usualDate===c.date||fulhamDate(c.usualDate)!==c.date)))return null;
    if(s.gss_code==='E09000013' && collections.some(c=>fulhamDate(c.date)!==c.date))return null;
    if(s.gss_code==='S12000028' && collections.some(c=>
      c.date==='2026-12-25'||c.date==='2027-01-01'||
      (c.bin_type==='food' && (c.date==='2026-12-26'||c.date==='2027-01-02') && c.dateSource!=='holiday')))return null;
    if(s.gss_code==='S12000011' && collections.some(c=>
      c.date==='2026-12-25'||c.date==='2027-01-01'||
      (c.colour==='brown' && c.date>='2026-12-25' && c.date<'2027-01-08')))return null;
    if(s.gss_code==='E09000030' && collections.some(c=>
      ['2026-12-31','2027-01-01','2027-01-03','2027-01-04'].includes(c.date)))return null;
    if(!s.provider && brightonArea(s.gss_code,s.postcode)){
      if(s.uprn || s.retrieved_at || !s.address.endsWith(', '+s.postcode))return null;
      const home=s.address.slice(0,-s.postcode.length-2);
      const flat=/^Flat [1-9]\d{0,3}[a-z]?(?:, [a-z0-9][a-z0-9 .’'&-]{0,74}){2}$/i;
      if(!flat.test(home) && !/^\d+[a-z]? [\p{L}\d][\p{L}\d .’'&-]{0,89}$/iu.test(home))return null;
      if(s.collections.some(c=>c.dateSource!=='council' || c.frequency!=='unknown' ||
        !['general','food','recycling','garden'].includes(c.bin_type) ||
        (c.notes!==undefined && (c.bin_type!=='food' || c.notes!=='Shared food waste'))) ||
        new Set(s.collections.map(c=>c.bin_type)).size!==s.collections.length)return null;
      return {...s,council:'Brighton & Hove',collections};
    }
    if(!s.provider){
      if(!isMapArea(s.gss_code)||!/^pm-\d{5,12}$/.test(s.uprn)||
        (numberedArea(s.gss_code) || (hasMapLabels(s.gss_code) && !s.address.startsWith('Selected property near '))
          ? !s.address.endsWith(', '+s.postcode)||!/^\d{1,4} [^,]+, /.test(s.address)
          : s.address!=='Selected property near '+s.postcode))return null;
      return {...s,collections};
    }
    if(!binableArea(s.gss_code,s.postcode)||
      !s.address.endsWith(', '+s.postcode)||!/^\d+[a-z]? [^,]+, /i.test(s.address))return null;
    if(s.gss_code==='E06000060'){
      if(collections.some(c=>c.dateSource!=='calendar'))return null;
      return {...s,collections:collections.map(c=>({...c,bucksArea:amershamPostcode(s.postcode)?'south' as const:'north' as const})),uprn:'',council:cities[s.gss_code]};
    }
    if(s.gss_code==='S12000036'){
      // Recheck older copies before displaying a bin colour.
      const street=s.address.split(',')[0].replace(/^\d+[a-z]? /i,'');
      return {...s,collections:checkThursdays(street,collections),uprn:'',council:cities.S12000036};
    }
    const result=s.gss_code==='E06000018'?nottinghamDates(s.collections,today,s.newYearConflict):{collections,newYearConflict:undefined};
    if(!result.collections.length)return null;
    return {...s,...result,newYearConflict:result.newYearConflict,uprn:'',council:cities[s.gss_code]};
  }catch{return null;}
}

export function sameHome(a:Selection,b:Selection){
  // UK Bin Day map copies have no provider field after validation. A
  // Brighton council match and a Binable result must stay separate.
  return (a.provider==='binable')===(b.provider==='binable') &&
    a.bolsoverCalendar===b.bolsoverCalendar && a.uprn===b.uprn && a.gss_code===b.gss_code && a.postcode===b.postcode &&
    a.address.toLowerCase()===b.address.toLowerCase();
}
export function compareVisits(a:BinSchedule,b:BinSchedule,now=new Date()){
  if(!sameHome(a,b))return null;
  const today=londonDateKey(now);
  const keys=(s:BinSchedule)=>new Set([
    ...s.collections.filter(c=>c.date>=today)
      .map(c=>[c.date,c.bin_type,c.colour,c.notes??null,...(c.collectionTimes??[]).slice().sort()].join('/')),
    // A range is one visit per service, never a visit on every possible day.
    ...(s.collectionWindows??[]).filter(w=>w.second>=today)
      .flatMap(w=>w.services.map(label=>JSON.stringify([w.first,w.second,label]))),
  ]);
  const old=keys(a), current=keys(b);
  return {added:[...current].filter(k=>!old.has(k)).length,
    missing:[...old].filter(k=>!current.has(k)).length};
}

// Compare the coverage of dated visits only. A shorter feed cannot tell us
// that the later visits have been cancelled. Never merge two snapshots.
export function shorterCalendar(a:BinSchedule,b:BinSchedule,now=new Date()){
  if(!sameHome(a,b) || Date.parse(b.cached_at)<Date.parse(a.cached_at))return null;
  const today=londonDateKey(now);
  const end=(s:BinSchedule)=>s.collections.reduce((last,c)=>
    c.date>=today && c.dateSource!=='estimate' && c.date>last?c.date:last,'');
  const previous=end(a),current=end(b);
  return current && current<previous?{previous,current}:null;
}

type Selection=Pick<BinSchedule,'provider'|'gss_code'|'address'|'postcode'|'uprn'|'bolsoverCalendar'>;

// Only a resident's existing opt-in copy is eligible. A named address and a
// point with the same postcode are distinct. Bolsover requires an explicit repeat choice.
function matchingCopy(raw:string|null,selection:Selection,now:Date){
  const saved=readCopy(raw,now);
  if(!saved || (saved.gss_code==='E07000033' && !selection.bolsoverCalendar) || !sameHome(saved,selection))return null;
  return saved;
}

// A paused, unreachable or link-only lookup may show an explicitly saved, still-valid copy.
// Re-read at failure time so an expired or forgotten home cannot return.
export function savedAfterLookupFailure(selection:Selection,now=new Date()){
  try{return matchingCopy(localStorage.getItem(DEVICE_KEY),selection,now);}
  catch{return null;}
}

export function recentSelection(raw:string|null,selection:Selection,now=new Date()){
  const saved=matchingCopy(raw,selection,now);
  if(!saved)return null;
  // readCopy already enforces the 24-hour limit from the source time.
  // Only UK Bin Day lookups have a separate one-hour server retrieval window.
  const source=Date.parse(saved.cached_at);
  const checked=saved.retrieved_at && !saved.provider && !saved.rotherCopy
    ? Date.parse(saved.retrieved_at) : source;
  if(checked<source || checked>now.getTime() || londonDateKey(new Date(checked))!==londonDateKey(now) ||
    now.getTime()-checked>=3600000 || Date.parse(saved.expires_at)<=now.getTime())return null;
  return saved;
}

export function recentDeviceSelection(selection:Selection){
  try{return recentSelection(localStorage.getItem(DEVICE_KEY),selection);}
  catch{return null;}
}
