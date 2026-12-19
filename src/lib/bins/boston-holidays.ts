import type {BinCollection,CollectionWindow} from './types';

// https://www.boston.gov.uk/WasteCalendar — Christmas 2026. A purple
// collection already reported on another weekday is not a Monday round.
export function bostonEvent(row:BinCollection):BinCollection{
  if(row.bin_type==='general' && row.colour==='green' && row.date==='2026-12-25'){
    return {...row,date:'2026-12-28',dateSource:'holiday'};
  }
  if(row.bin_type==='recycling' && row.colour==='purple' && row.date==='2026-12-28'){
    return {...row,date:'2026-12-29',windowEnd:'2027-01-02',dateSource:'holiday'};
  }
  return row;
}

export const paperWindow:CollectionWindow={
  first:'2026-12-29',second:'2027-01-02',services:['Purple bin · Paper and card'],
};

// A second possible replacement in the same response isn't confirmation.
export function bostonVisits(rows:BinCollection[]){
  if(!rows.some(e=>e.windowEnd))return rows;
  return rows.filter(e=>e.windowEnd || e.colour!=='purple' ||
    e.date<paperWindow.first || e.date>paperWindow.second);
}
