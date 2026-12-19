// https://www.stockton.gov.uk/festive-hours
// Both Friday rounds move to Monday. Tuesday to Thursday remain unchanged.
export function stocktonDate(date:string) {
  if(date==='2026-12-25')return '2026-12-28';
  if(date==='2027-01-01')return '2027-01-04';
  return date;
}

// The council publishes two weeks. Only residents can identify which
// of their normal weeks includes fortnightly general waste.
export const stocktonWeeks=[
  {day:'Tuesday',usual:['2026-12-22','2026-12-29']},
  {day:'Wednesday',usual:['2026-12-23','2026-12-30']},
  {day:'Thursday',usual:['2026-12-24','2026-12-31']},
  {day:'Friday',usual:['2026-12-25','2027-01-01']},
];

export function stocktonTimetable(day:string,green:string,today:string){
  const week=stocktonWeeks.find(w=>w.day===day);
  if(!week)return [];
  return week.usual.map(usual=>({usual,date:stocktonDate(usual),general:green===usual}))
    .filter(row=>row.date>=today);
}
