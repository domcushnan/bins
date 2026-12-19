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
