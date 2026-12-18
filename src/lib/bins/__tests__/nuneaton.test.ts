import { expect,it } from 'vitest';
import { nuneatonOptions } from '../adapters/nuneaton';
const pc='CV11 4PZ';
const choices=nuneatonOptions(pc,new Date('2026-12-18T12:00Z'));
it('offers ten distinct calendars and keeps them bound to the postcode',()=>{
  expect(new Set(choices.map(c=>c.choice.uprn)).size).toBe(10);
  const next=nuneatonOptions(pc,new Date('2027-01-03'));
  expect(next.map(c=>c.choice.uprn)).toEqual(choices.map(c=>c.choice.uprn));
  expect(next[8].choice.display).toContain('Saturday 2 January');
  expect(nuneatonOptions('CV11 4AA',new Date('2026-12-18'))[0].choice.uprn).not.toBe(choices[0].choice.uprn);
  expect(nuneatonOptions(pc,new Date('2027-10-01'))).toEqual([]);
});
it('uses published Friday changes, separates opposite rounds and skips the garden pause',()=>{
  const on=(i:number,d:string)=>choices[i].collections.filter(c=>c.date===d).map(c=>c.colour);
  expect(on(8,'2026-12-27')).toEqual(['brown','green']);
  expect(on(9,'2026-12-27')).toEqual(['black']);
  expect(on(8,'2027-01-02')).toEqual(['black']);
  expect(on(9,'2027-01-02')).toEqual(['brown','green']);
  expect(on(8,'2027-01-22')).toEqual(['brown']);
  expect(on(8,'2027-02-05')).toEqual(['brown','green']);
  expect(on(0,'2026-12-28')).toEqual(['black']);
  for (const {collections} of choices){
    expect(collections.every(c=>c.dateSource==='calendar' && !['2026-12-25','2027-01-01'].includes(c.date))).toBe(true);
    expect(collections.filter(c=>c.colour==='green' && c.date>='2027-01-17' && c.date<'2027-02-01')).toEqual([]);
  }
});
