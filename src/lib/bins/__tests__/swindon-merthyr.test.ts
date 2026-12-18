import {expect,it} from 'vitest';
import {swindonDates} from '../adapters/swindon';
import {merthyrDates} from '../adapters/merthyr-tydfil';
import {obsoleteSchedule} from '../collection-time';
import {estimateRisk} from '../date-source';

it('reads dated household panels and merges overlapping food collections',()=>{
  const panel=(heading:string,date:string)=>`<div class="bin-collection-content">
    <div class="content-left"><h3>${heading}</h3></div>
    <span class="nextCollectionDate">Thursday, 24 December 2026</span>
    <div class="collection-next"><div class="row"><span>${date}</span></div></div></div>`;
  const dates=swindonDates(panel('Food bin','Monday, 4 January 2027')+
    panel('Recycling and food waste','Monday, 11 January 2027')+
    panel('Clinical','Friday, 25 December 2026')+panel('Food bin','Friday, 4 January 2027'),new Date('2026-12-18'));
  expect(dates.map(d=>[d.date,d.bin_type])).toEqual([
    ['2026-12-24','food'],['2026-12-24','recycling'],['2027-01-04','food'],
    ['2027-01-11','recycling'],['2027-01-11','food']]);
  expect(estimateRisk('E06000030')).toBeNull();
  expect(obsoleteSchedule('E06000030',[{...dates[0],dateSource:undefined}])).toBe(true);
});

it('changes collection weeks on Monday and keeps deferred Friday collections visible',()=>{
  const now=new Date('2026-12-18');
  expect(merthyrDates(1,2,1,false,now)[0]).toBe('2026-12-21');
  expect(merthyrDates(1,2,2,false,now)[0]).toBe('2026-12-28');
  expect(merthyrDates(5,2,0,false,now)).toEqual(['2026-12-18','2026-12-27','2027-01-03','2027-01-08']);
  expect(merthyrDates(5,1,1,false,new Date('2026-12-26'))[0]).toBe('2026-12-27');
  expect(merthyrDates(5,2,2,true,now)).toEqual([]);
  expect(estimateRisk('W06000024')).toBe('estimated');
});

it('retains the round-change letter warning alongside postcode uncertainty',async()=>{
  const {dateNotice,merthyrChanges}=await import('../date-source');
  expect(dateNotice('W06000024')).toContain(merthyrChanges);
  expect(dateNotice('W06000024')).toContain('estimated');
});
