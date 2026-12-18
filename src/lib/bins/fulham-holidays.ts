// H&F Christmas 2026 household rubbish and recycling timetable.
// https://fulhamwire.co.uk/fulham-bin-collection-days/
export const fulhamHoliday:Readonly<Record<string,string>>={
  '2026-12-24':'2026-12-24', '2026-12-25':'2026-12-27', '2026-12-26':'2026-12-27',
  '2026-12-28':'2026-12-28', '2026-12-29':'2026-12-29', '2026-12-30':'2026-12-30',
  '2026-12-31':'2026-12-31', '2027-01-01':'2027-01-02', '2027-01-02':'2027-01-02',
  '2027-01-04':'2027-01-04',
};
export function fulhamDate(day:string){
  return fulhamHoliday[day]??day;
}
