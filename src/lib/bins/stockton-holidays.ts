// https://www.stockton.gov.uk/festive-hours
// Both Friday rounds move to Monday. Tuesday to Thursday remain unchanged.
export function stocktonDate(date:string) {
  if(date==='2026-12-25')return '2026-12-28';
  if(date==='2027-01-01')return '2027-01-04';
  return date;
}
