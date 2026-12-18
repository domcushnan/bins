export type WeekdayCode='W06000014'|'E09000023'|'E09000019';
export function weekdayCalendar(code:string):code is WeekdayCode {
  return code==='W06000014'||code==='E09000023'||code==='E09000019';
}
