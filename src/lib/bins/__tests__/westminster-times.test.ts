import { it,expect } from 'vitest';
import { parseStreetReport } from '../adapters/westminster';
import { buildCalendar } from '../accounts/ics';
import { obsoleteSchedule } from '../collection-time';

const code='E09000033';
const now=new Date('2026-12-18T07:00Z');
const table=(id:string,rows:string[][])=>'<div id="'+id+'"><table>'+rows.map(c=>'<tr><td>'+c.join('</td><td>')+'</td></tr>').join('')+'</table></div>';
const recycling=(days:string)=>table('pnlrecyclingcollections',[
  ['Road','Recycling Collection','',days,'08:00 - 09:00','',''],
  ['Road (BOS)','Blue (business) recycling bag collection','','Mon - Fri','19:30 - 20:30','Sat','19:30 - 20:30'],
]);
const rubbish=table('pnlrubbishcollection',[
  ['Road','Mon - Fri','09:00 - 10:00','Sat','10:00 - 11:00'],
  ['Road','Mon - Fri','00:30 - 01:30','',''],
]);
it('excludes business rounds before applying the Friday-only recycling exception',()=>{
  const rows=parseStreetReport(recycling('Fri')+rubbish,now);
  expect(rows.filter(r=>r.bin_type==='recycling').map(r=>[r.date,r.dateSource,r.collectionTimes])).toEqual([
    ['2026-12-18','estimate',['08:00–09:00']],['2026-12-26','holiday',[]],
  ]);
  expect(rows.some(r=>r.date==='2026-12-25')).toBe(false);
  expect(rows.find(r=>r.bin_type==='general')?.collectionTimes).toEqual(['00:30–01:30','09:00–10:00']);
  expect(rows.find(r=>r.date==='2026-12-19')?.collectionTimes).toEqual(['10:00–11:00']);
  expect(parseStreetReport(recycling('Wed, Fri'),now).some(r=>r.date==='2026-12-26')).toBe(false);
});
it('keeps legacy mixed business rows out of caches and reminders',()=>{
  const rows=parseStreetReport(recycling('Fri'),now);
  const old={...rows[0],date:'2026-12-20',collectionTimes:undefined};
  expect(obsoleteSchedule(code,[old])).toBe(true);
  expect(obsoleteSchedule(code,rows)).toBe(false);
  const ics=buildCalendar({code,council:'Westminster',siteUrl:'https://example.org',uidSeed:'test',collections:[old,...rows]}).replace(/\r\n /g,'');
  expect(ics).toContain('08:00–09:00');
  expect(ics).toContain('time unconfirmed');
  expect(ics).not.toMatch(/20261220|7am|Bins out tonight/);
});
