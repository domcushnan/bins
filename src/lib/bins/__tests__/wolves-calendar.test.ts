import {it,expect} from 'vitest';
import {wolvesCalendar,isWolvesLink} from '../adapters/wolverhampton-calendar';
import {collectionLabel} from '../collection-label';
import {jointService} from '../shared-service';

const now=new Date('2026-12-18T10:00Z');
const row={month:'December 2026',day:'Fri, 18 Dec',services:['service service-row recycling','service service-row food']};
it('keeps direct dates only, with service classes and explicit month headers',()=>{
  const rows=wolvesCalendar([row,row,
    {month:'January 2027',day:'Fri, 8 Jan',services:['service domestic','service food']},
    {month:'February 2027',day:'Fri, 26 Feb',services:['service garden']},
  ],now);
  expect(rows.map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-18','recycling'],['2026-12-18','food'],['2027-01-08','general'],
    ['2027-01-08','food'],['2027-02-26','garden']]);
  expect(rows.every(c=>c.dateSource==='calendar')).toBe(true);
  expect(collectionLabel('E08000031',rows[4])).toContain('subscribers only');
  expect(collectionLabel('E08000031',rows[0])).toContain('Black');
});
it('rejects contradictory dates, ambiguous classes and elapsed visits',()=>{
  expect(wolvesCalendar([{...row,day:'Thu, 18 Dec'},{...row,day:'Fri, 11 Dec'},
    {...row,month:'January 2027'},{...row,services:['service food garden','service unknown']}],now)).toEqual([]);
});
it('only follows the offered calendar on the council origin',()=>{
  const url='https://www.wolverhampton.gov.uk/calendar-page?uprn=123456';
  expect(isWolvesLink(url,'123456')).toBe(true);
  expect(isWolvesLink(url,'111111')).toBe(false);
  expect(isWolvesLink(url+'&uprn=123456','123456')).toBe(false);
  expect(isWolvesLink(url.replace('gov.uk','example.org'),'123456')).toBe(false);
  expect(jointService('E08000031',{gss_code:'E08000031',active:false,adapter_type:'custom',
    scrape_status:'error',last_success:'2026-12-17T03:32:14.348+00:00',notes:'Disabled'})).toBe(false);
});
