import type {BinCollection} from './types';
import {collectionDateKey} from './collection-time';

// https://www.merthyr.gov.uk/media/8796/refuse-and-recycling-collection-policy-2022.pdf
// Section 3.10. Only display after the resident confirms the shared round.
export function merthyrFood(rows:BinCollection[],today:string):BinCollection[]{
  if(rows.some(row=>row.bin_type==='food'))return [];
  const dates=new Set(rows.filter(row=>row.bin_type==='recycling' &&
    row.date>=today && collectionDateKey(row.date)===row.date).map(row=>row.date));
  return [...dates].sort().map(date=>({
    date,bin_type:'food',frequency:'unknown',colour:'unknown',
    dateSource:'estimate',notes:'Food caddy (reminder)',
  }));
}

// A Thursday recycling collection can share a round with Tuesday refuse.
// Compare actual upcoming weekdays without inferring a repeating rotation.
export function merthyrSplit(rows:BinCollection[],today:string){
  const next=(type:'general'|'recycling')=>rows.filter(r=>
    r.bin_type===type && r.date>=today && collectionDateKey(r.date)===r.date &&
    (r.dateSource==='council'||r.dateSource==='holiday')).map(r=>r.date).sort()[0];
  const general=next('general'),recycling=next('recycling');
  if(!general||!recycling||new Date(general).getUTCDay()===new Date(recycling).getUTCDay())return null;
  return {general,recycling};
}
