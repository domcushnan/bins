// https://www.towerhamlets.gov.uk/News_events/2026/December/Service-updates-between-Christmas-and-the-new-year.aspx
// The property form sometimes prints the revised weekday with the unrevised
// number, e.g. "Wednesday (Normally Thursday) 24 December". Match the
// published move only when two later visits confirm that service's weekday.
const changes=[
  ['2026-12-21','2026-12-20','2027-01-11','2027-01-18'],
  ['2026-12-22','2026-12-21','2027-01-05','2027-01-12'],
  ['2026-12-23','2026-12-22','2027-01-06','2027-01-13'],
  ['2026-12-24','2026-12-23','2027-01-07','2027-01-14'],
  ['2026-12-25','2026-12-24','2027-01-08','2027-01-15'],
];
type Visit={date:string,type:{label:string}};
export function towerVisit(day:string,label:string,rows:Visit[]){
  // The borough says there is no service on these dates. The property
  // results disagree. Never translate a 31 Dec entry into a 2 Jan visit.
  if(['2026-12-26','2026-12-27','2026-12-31','2027-01-01','2027-01-03','2027-01-04'].includes(day))return null;
  if(day<'2026-12-20'||day>'2026-12-25')return day;
  const same=rows.filter(v=>v.type.label.trim().toLowerCase()===label.trim().toLowerCase());
  const week=same.filter(v=>v.date>='2026-12-20' && v.date<='2026-12-25');
  if(week.length!==1)return null;
  const later=same.filter(v=>v.date>='2027-01-05' && v.date<='2027-01-18');
  if(later.length!==2)return null;
  const match=changes.find(([normal,holiday,a,b])=>
    (day===normal || day===holiday) && later.some(v=>v.date===a) && later.some(v=>v.date===b));
  return match?.[1]??null;
}
