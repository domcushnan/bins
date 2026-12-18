import {expect,it} from 'vitest';
import {parseSouthendCollections} from '../adapters/southend-on-sea';
import {wasteWorksNext} from '../adapters/_wasteworks-next';
import {buildCalendar} from '../accounts/ics';
import {obsoleteSchedule} from '../collection-time';
import {collectionLabel} from '../collection-label';

const now=new Date('2026-12-18T05:00:00Z');
const opts={council:'Example',uidSeed:'example',siteUrl:'https://example.invalid',now};
it('removes cancelled garden visits including both closure boundaries from schedules, cache and feeds',()=>{
  const dates=['2026-12-21','2026-12-22','2026-12-23','2027-01-11','2027-01-12'];
  const rows=parseSouthendCollections({wasteCollectionDates:Object.fromEntries(dates.map((collectionDate,i)=>
    ['container'+i+'CollectionDetails',{collectionDate,containerDescription:'Garden Waste'}]))},now);
  expect(rows.map(r=>r.date)).toEqual([dates[0],dates[4]]);
  const cached=[{...rows[0],date:dates[2]}];
  expect(obsoleteSchedule('E06000033',cached)).toBe(true);
  expect(buildCalendar({...opts,code:'E06000033',collections:cached})).not.toContain('DTSTART;VALUE=DATE:20261223');
});
it('keeps different recycling streams on one day and checks yearless weekdays',()=>{
  const block=(s:string,d='Monday, 4th January')=>'<h3 class="waste-service-name">'+s+'</h3><dl><dt>Next collection</dt><dd>'+d+'</dd></dl>';
  const rows=wasteWorksNext(block('Paper & Cardboard')+block('Mixed Recycling (Cans, Plastics & Glass)')+block('Food Waste','Friday, 4th January'),now);
  expect(rows.map(c=>collectionLabel('E09000006',c))).toEqual(['Paper and card','Plastics, cans and glass']);
  expect(rows.map(c=>c.date)).toEqual(['2027-01-04','2027-01-04']);
  expect(collectionLabel('E09000004',rows[0])).toBe('Paper and card');
  expect(collectionLabel('S12000041',{...rows[0],colour:'blue'})).toContain('Blue bin');
  expect(collectionLabel('E06000033',{...rows[0],colour:'pink'})).toBe('Pink lid recycling');
});
