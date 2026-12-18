import {daysBetween,formatCollectionDate} from './collection-time';
import type {BinCollection} from './types';

// The feed can end a weekly service before the rest of the household's
// calendar. Do not interpret absence on later dates as a cancellation.
export function serviceHorizon(code:string,visits:BinCollection[],today:string){
  const powys=code==='W06000023';
  if(!powys && code!=='E08000025' && code!=='E08000028')return null;
  const last=new Map<string,string>();
  for(const v of visits){
    if(v.date<today || v.dateSource!=='council')continue;
    if(v.date>(last.get(v.bin_type)??''))last.set(v.bin_type,v.date);
  }
  const food=last.get('food');
  const end=[...last.values()].sort().at(-1);
  if(!food || !end || daysBetween(food,end)<7)return null;
  const both=powys && last.get('recycling')===food;
  return (both?'Food waste and recycling dates':'Food waste dates')+' are listed through '+
    formatCollectionDate(food)+'. Check again for later collections.';
}
