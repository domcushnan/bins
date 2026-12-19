import {expect,it} from 'vitest';
import {coverageResult} from '../coverage-window';
import {enfieldOptions,enfieldHomes} from '../adapters/enfield-holidays';
it('applies the published changes only to the selected order of bins',()=>{
  const on=(date:string)=>enfieldOptions('EN1 3UL',new Date(date+'T12:00Z'));
  const all=on('2026-12-18');
  expect(all).toHaveLength(15);
  const days=['29 05','30 06','31 07','24 02 08','28 04 09'];
  all.slice(0,10).forEach(({collections},i)=>{
    expect(collections.filter(c=>c.bin_type==='food').map(c=>c.date.slice(-2)).join(' ')).toBe(days[Math.floor(i/2)]);
    expect(collections[0].bin_type).toBe(i%2?'recycling':'general');
    expect(collections[2].bin_type).toBe(i%2?'general':'recycling');
  });
  for(const [i,row] of all.slice(10).entries()){
    expect(row.collections.every(c=>c.bin_type==='food')).toBe(true);
    expect(row.collections.map(c=>c.date.slice(-2)).join(' ')).toBe(days[i]);
  }
  expect(on('2027-01-09')).toHaveLength(3);
  expect(on('2027-01-10')).toEqual([]);
});

it('applies the council shift once and never substitutes a disputed recycling date',()=>{
  const choices=(pc:string,date='2026-12-19')=>enfieldHomes(pc,new Date(date+'T10:00Z'));
  const a=choices('EN1 3RA'),b=choices('N14 6QH');
  expect(a).toHaveLength(16);
  expect(b).toHaveLength(16);
  expect(a[0].choice.uprn).not.toBe(b[0].choice.uprn);
  expect(a[0].collections.map(c=>[c.bin_type,c.date,c.dateSource])).toEqual([
    ['food','2026-12-23','calendar'],['recycling','2026-12-23','calendar'],['general','2026-12-31','holiday'],
  ]);
  expect(a[0].collections[2].usualDate).toBe('2026-12-30');
  expect(b[0].collections.map(c=>[c.date,c.bin_type])).toEqual([['2026-12-21','food'],['2026-12-21','general']]);
  expect(choices('N14 6QH','2026-12-22').some(o=>o.choice.uprn.includes('-home-'))).toBe(false);
  expect(choices('EN1 3RA','2026-12-31')[0].collections).toHaveLength(1);
  expect(choices('EN1 3RA','2027-01-01').some(o=>o.choice.uprn.includes('-home-'))).toBe(false);
  expect(coverageResult('E09000010','partial','2027-01-01')).toBe('calendar');
});
