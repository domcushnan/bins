import {createHash} from 'node:crypto';
import {londonDateKey} from './collection-time';
import type {BinAddress,BinCollection} from './types';
import copies from './rother-checked.json';

// Find My Nearest © Rother District Council. Dates only, no council addresses.
// https://www.rother.gov.uk/privacy-copyright-and-legal/
// Call only after the server has reselected the offered open property point.
export function rotherChecked(choice:BinAddress,now=new Date()){
  const {postcode,uprn}=choice;
  if(!/^pm-\d{5,12}$/.test(uprn)||!Object.hasOwn(copies,postcode))return null;
  const row=copies[postcode as keyof typeof copies];
  const key=createHash('sha256').update(postcode+'/'+uprn.slice(3)).digest('hex').slice(0,32);
  if(row.key!==key || now.getTime()<Date.parse(row.checked))return null;
  const today=londonDateKey(now);
  const collections:BinCollection[]=[];
  for(const [date,bin_type] of row.events){
    if(date<today)continue;
    if(bin_type!=='general' && bin_type!=='food' && bin_type!=='recycling' && bin_type!=='garden')return null;
    collections.push({date,bin_type,dateSource:'council',colour:'unknown',frequency:'unknown'});
  }
  if(!collections.length)return null;
  // December and January in London use UTC. Stop serving a day once it passes.
  const expires_at=new Date(Date.parse(collections[0].date)+86400000).toISOString();
  return {rotherCopy:true as const,cached_at:row.checked,expires_at,collections};
}
