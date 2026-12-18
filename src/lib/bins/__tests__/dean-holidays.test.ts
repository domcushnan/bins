import {expect,it} from 'vitest';
import {deanOptions} from '../adapters/dean-holidays';
import {residentAdapter} from '../adapters/alternating-rounds';

const on=(date:string)=>deanOptions('GL17 0DY',new Date(date+'T12:00Z'));
it('keeps Friday refuse separate and combines the two recycling rounds',()=>{
  const all=on('2026-12-18');
  expect(all).toHaveLength(10);
  expect(new Set(all.map(r=>r.choice.uprn)).size).toBe(10);
  for(const r of all.slice(0,8)){
    expect(r.collections.filter(c=>c.bin_type==='recycling')).toHaveLength(2);
    expect(r.collections.find(c=>c.bin_type==='general')?.date).toBe(r.choice.uprn.slice(-10));
  }
  expect(all[8].collections.map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-28','general'],['2027-01-02','recycling'],
  ]);
  expect(all[9].collections.map(c=>c.date)).toEqual(['2027-01-02','2027-01-02']);
  expect(on('2027-01-02').map(r=>r.collections.length)).toEqual([1,2]);
  expect(on('2027-01-03')).toEqual([]);
  expect(residentAdapter('E07000080',{gss_code:'E07000080',active:true})).toBeNull();
});
