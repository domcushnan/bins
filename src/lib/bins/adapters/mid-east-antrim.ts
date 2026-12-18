import {localLookup} from '../local';
import {plannedAdapter} from '../factories/planned';
import {parseLancasterCollections,residentPortal} from './lancaster';

export const MID_EAST_ANTRIM_GSS_CODE='N09000008';

// https://www.midandeastantrim.gov.uk/bincollections links to Whitespace.
// The HTML contains full UK dates before the portal formats them for display.
// Keep the portal's own labels. Some areas have a separate recycling provider.
export function antrimDates(html:string,now=new Date()){
  const events=parseLancasterCollections(html,now);
  if(!events) return null;
  for(const event of events){
    const name=event.notes??'';
    if(/organic brown bin/i.test(name)){
      event.bin_type='garden';
      event.colour='brown';
    }else if(/refuse black bin|residual black bin/i.test(name)){
      event.bin_type='general';
      event.colour='black';
    }else if(/recycling blue bin/i.test(name)){
      event.bin_type='recycling';
      event.colour='blue';
    }
    event.dateSource='council';
    event.frequency='unknown';
  }
  return events;
}

// The public portal returned HTTP 403 from production. Avoid repeat requests.
export const midEastAntrimAdapter=localLookup()?residentPortal('https://nimea-wrp.whitespacews.com/',antrimDates):
  plannedAdapter(MID_EAST_ANTRIM_GSS_CODE,'Portal unavailable from hosted lookup');
