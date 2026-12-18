import {westminsterAdapter} from './adapters/westminster';
import {daysBetween,londonDateKey} from './collection-time';
import type {BinCollection} from './types';

type Street={usrn:string,rows:BinCollection[]};
const cache=new Map<string,{expires:number,task:Promise<Street|null>}>();

// Cache only a council street reference and timetable, never the directory
// session. Two households on the same exact street share the comparison.
export async function streetSchedule(postcode:string,street:string){
  const name=street.trim().toLowerCase();
  const key=londonDateKey(new Date())+'/'+name;
  const now=Date.now();
  const previous=cache.get(key);
  if(previous && previous.expires>now)return previous.task;
  const task=(async()=>{
    const options=await westminsterAdapter.lookupAddresses(postcode,street);
    if(options.length!==1 || options[0].display.trim().toLowerCase()!==name)return null;
    const rows=await westminsterAdapter.getCollections(options[0]);
    return rows.length?{usrn:options[0].uprn,rows}:null;
  })();
  if(cache.size>=128)cache.delete(cache.keys().next().value!);
  const entry={task,expires:now+3600000};
  cache.set(key,entry);
  try{
    const result=await task;
    if(!result)entry.expires=now+60000;
    return result;
  }catch(error){
    if(cache.get(key)===entry)cache.delete(key);
    throw error;
  }
}

// Never replace missing or conflicting provider dates with projected visits.
// Retain council time windows only for the two-week comparison period.
export function matchServices(rows:BinCollection[],visits:BinCollection[],now:Date){
  const today=londonDateKey(now);
  const inRange=(v:BinCollection)=>v.date>=today && daysBetween(today,v.date)<14;
  const key=(v:BinCollection)=>v.date+'/'+v.bin_type;
  const expected=new Map(rows.filter(inRange).map(v=>[key(v),v]));
  const supplied=visits.filter(inRange);
  if(new Set(supplied.map(key)).size!==supplied.length || expected.size!==supplied.length || supplied.some(v=>!expected.has(key(v))))return [];
  return supplied.map(v=>({...v,collectionTimes:expected.get(key(v))?.collectionTimes}));
}
