import type {BinCollection} from './types';

// Enfield publishes the holiday moves and weekly frequency separately.
// The second week is a reminder, never a property event or ICS entry.
// https://www.enfield.gov.uk/services/rubbish-and-recycling/find-my-collection-day
// https://www.enfield.gov.uk/services/rubbish-and-recycling/christmas-and-new-year-rubbish-and-recycling-collections
export const enfieldMoves:Record<string,[string,string]>={
  '2026-12-28':['2026-12-21','2026-12-29'],
  '2026-12-29':['2026-12-22','2026-12-30'],
  '2026-12-30':['2026-12-23','2026-12-31'],
  '2026-12-31':['2026-12-24','2027-01-02'],
};

export function enfieldFoodReminder(rows:BinCollection[],today:string){
  const food=rows.filter(r=>r.bin_type==='food');
  if(food.length>1)return null;
  for(const [usual,[prior,date]] of Object.entries(enfieldMoves)){
    if(date<today)continue;
    const matched=food.length===1 && food[0].date===prior && food[0].dateSource==='calendar' &&
      rows.some(r=>r.date===prior && r.dateSource==='calendar' && (r.bin_type==='general'||r.bin_type==='recycling'));
    // The adapter only emits a holiday move when both bins and food
    // corroborated the original weekday, even if the first visit has passed.
    const moved=!food.length && today>prior && rows.some(r=>r.dateSource==='holiday' &&
      r.usualDate===usual && r.date===date && (r.bin_type==='general'||r.bin_type==='recycling'));
    if(matched||moved)return {usual,date};
  }
  return null;
}
