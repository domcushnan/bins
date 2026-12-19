import {expect,it} from 'vitest';
import {deanOptions} from '../adapters/dean-holidays';
import {residentAdapter} from '../adapters/alternating-rounds';

const on=(date:string)=>deanOptions('GL17 0DY',new Date(date+'T12:00Z'));
it('keeps Friday refuse separate and combines the two recycling rounds',()=>{
  const all=on('2026-12-18');
  expect(all).toHaveLength(15);
  expect(new Set(all.map(r=>r.choice.uprn)).size).toBe(15);
  for(const r of all.slice(0,8)){
    expect(r.collections.filter(c=>c.bin_type==='recycling')).toHaveLength(2);
    expect(r.collections.find(c=>c.bin_type==='general')?.date).toBe(r.choice.uprn.slice(-10));
  }
  expect(all[8].collections.map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-28','general'],['2027-01-02','recycling'],
  ]);
  expect(all[9].collections.map(c=>c.date)).toEqual(['2027-01-02','2027-01-02']);
  expect(on('2027-01-02').map(r=>r.collections.length)).toEqual([1,2,1]);
  expect(on('2027-01-03')).toEqual([]);
  expect(residentAdapter('E07000080',{gss_code:'E07000080',active:true})).toBeNull();
});

it('keeps the weekly-only choice separate and does not project Friday food',()=>{
  const all=on('2026-12-19');
  for(const opt of all.slice(10)){
    const friday=opt.choice.display.startsWith('Friday');
    expect(opt.collections.some(c=>c.bin_type==='general')).toBe(false);
    expect(opt.collections.filter(c=>c.bin_type==='food')).toHaveLength(friday?0:2);
    expect(opt.collections.filter(c=>c.bin_type==='recycling')).toHaveLength(friday?1:2);
  }
});

it.each([['GL14 1BP','2026-12-28'],['GL14 2PX','2026-12-23']])('restricts %s to its one checked household and visit', (pc,day)=>{
  const now=new Date('2026-12-19T12:00Z');
  const list=deanOptions(pc,now);
  expect(list).toHaveLength(16);
  const home=list[0];
  expect(home.choice.uprn.startsWith('fd26-home-')).toBe(true);
  expect(home.collections.filter(c=>c.dateSource==='calendar').map(c=>[c.date,c.bin_type])).toEqual(
    [[day,'recycling'],[day,'food'],[day,'general']]);
  expect(home.collections.filter(c=>c.dateSource==='holiday')).toHaveLength(2);
  expect(list.slice(1).some(o=>o.collections.some(c=>c.dateSource==='calendar'))).toBe(false);
  expect(deanOptions('GL17 0DY',now).some(o=>o.choice.uprn===home.choice.uprn)).toBe(false);
  const after=new Date(Date.parse(day)+86400000);
  expect(deanOptions(pc,after).some(o=>o.choice.uprn===home.choice.uprn)).toBe(false);
});
