import {collectionDateKey} from './collection-time';
import type {BinCollection} from './types';

// https://www.blackpool.gov.uk/residents/waste-and-recycling/bin-collections/green-and-go-garden-waste-service
// The council gives two different November cutoffs. Use only the common
// pause and stop projecting before the Easter bank holidays.
export const gardenRestart='2027-01-18';
export const lastGardenEstimate='2027-03-25';
export function blackpoolGardenPause(date:string){
  return date>='2026-11-23' && date<gardenRestart;
}

// Subscription rounds can use another day. The resident supplies one
// scheduled green-lid date. Never extend from the main household bins.
export function blackpoolGarden(anchor:string,today:string):BinCollection[]{
  if(!anchor || anchor<gardenRestart || anchor>lastGardenEstimate || collectionDateKey(anchor)!==anchor)return [];
  const first=Date.parse(anchor);
  const weekday=new Date(first).getUTCDay();
  if(weekday===0 || weekday===6)return [];
  const visits:BinCollection[]=[];
  for(let time=first;time<=Date.parse(lastGardenEstimate);time+=14*86400000){
    const date=new Date(time).toISOString().slice(0,10);
    if(date<today)continue;
    visits.push({date,colour:'green',bin_type:'garden',frequency:'fortnightly',dateSource:'estimate',
      notes:date===anchor?'Date you entered':'Fortnightly estimate'});
  }
  return visits;
}
