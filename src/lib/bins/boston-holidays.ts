import type {BinCollection,CollectionWindow} from './types';

// https://www.boston.gov.uk/WasteCalendar — Christmas 2026. A purple
// collection already reported on another weekday is not a Monday round.
export const refuseChange={usual:'2026-12-25',revised:'2026-12-28'};
export const paperChange={usual:'2026-12-28',first:'2026-12-29',last:'2027-01-02'};
export function bostonEvent(row:BinCollection):BinCollection{
  if(row.bin_type==='general' && row.colour==='green' && row.date===refuseChange.usual){
    return {...row,date:refuseChange.revised,dateSource:'holiday'};
  }
  if(row.bin_type==='recycling' && row.colour==='purple' && row.date===paperChange.usual){
    return {...row,date:paperChange.first,windowEnd:paperChange.last,dateSource:'holiday'};
  }
  return row;
}

export const bostonPaperLabel='Purple bin or purple lid · Paper and card';
export const paperWindow:CollectionWindow={
  first:paperChange.first,second:paperChange.last,services:[bostonPaperLabel],
};

// A second possible replacement in the same response isn't confirmation.
export function bostonVisits(rows:BinCollection[]){
  if(!rows.some(e=>e.windowEnd))return rows;
  return rows.filter(e=>e.windowEnd || e.colour!=='purple' ||
    e.date<paperWindow.first || e.date>paperWindow.second);
}
