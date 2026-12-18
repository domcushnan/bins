import {expect,it} from 'vitest';
import {jointService} from '../shared-service';
import {matchesSouthGlosSelection,southGlosDates} from '../adapters/south-gloucestershire';
const now=new Date('2026-12-18T06:00Z');

it('keeps the two services on the same day and reads the next black bin across New Year',()=>{
  const rows=southGlosDates([
    ['Black bin','Thursday 7 January 2027'],
    ['Recycling','Wednesday 23 December 2026'],
    ['Food bin','Wednesday 23 December 2026'],
    ['Food bin','Wednesday 23 December 2026'],
  ],now);
  expect(rows.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
    ['2026-12-23','recycling','council'],
    ['2026-12-23','food','council'],
    ['2027-01-07','general','council'],
  ]);
});

it('excludes subscriptions, previous dates and inconsistent weekdays',()=>{
  expect(southGlosDates([
    ['Garden waste subscription','Thursday 7 January 2027'],
    ['Black bin','Wednesday 7 January 2027'],
    ['Food bin','Wednesday 16 December 2026'],
    ['Recycling','Not available'],
  ],now)).toEqual([]);
});

it('requires the exact selected property on the council detail response',()=>{
  const url='https://api.southglos.gov.uk/wastecomp/GetCollectionDetails?uprn=123';
  expect(matchesSouthGlosSelection(url,'123')).toBe(true);
  expect(matchesSouthGlosSelection(url,'12')).toBe(false);
  expect(matchesSouthGlosSelection(url+'&uprn=456','123')).toBe(false);
  expect(matchesSouthGlosSelection(url.replace('api.', 'other.'),'123')).toBe(false);
});

it('keeps the hosted lookup disabled after the address service timed out',()=>{
  const code='E06000025';
  const row={gss_code:code,active:true,adapter_type:'custom'};
  expect(jointService(code,row)).toBe(false);
  expect(jointService(code,{...row,active:false})).toBe(false);
  expect(jointService(code,null)).toBe(false);
});
