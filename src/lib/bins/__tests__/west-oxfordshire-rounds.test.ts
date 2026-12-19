import {expect,it} from 'vitest';
import {westOxfordshireOptions} from '../adapters/west-oxfordshire-rounds';
import {residentAdapter} from '../adapters/alternating-rounds';

const options=(day:string)=>westOxfordshireOptions('OX18 1BG',new Date(day+'T12:00Z'));
it('keeps paired green and grey weeks separate with corrected holiday dates',()=>{
  const rows=options('2026-12-18');
  expect(rows).toHaveLength(10);
  const moves=['29','30','31','02','28'];
  for(const [i,row] of rows.entries()){
    const food=row.collections.filter(c=>c.bin_type==='food');
    expect(food).toEqual(rows[i^1].collections.filter(c=>c.bin_type==='food'));
    expect(food.find(c=>c.dateSource==='holiday')?.date.slice(-2)).toBe(moves[Math.floor(i/2)]);
    for(const {date} of food){
      const pair=[row,rows[i^1]].flatMap(r=>r.collections.filter(c=>c.date===date).map(c=>c.bin_type));
      expect(pair.sort()).toEqual(['food','food','general','recycling',...(date<'2026-12-25'||date>'2027-01-09'?['garden']:[])].sort());
    }
  }
  expect(rows[0].choice.display).toBe('Monday · Calendar 1 · Grey bin due 14 Dec');
  expect(rows[9].collections.find(c=>c.bin_type==='general')?.date).toBe('2026-12-28');
});
it('resumes Friday garden on the 8th while recycling shifts to Saturday',()=>{
  expect(options('2027-01-08')[8].collections.slice(0,3).map(c=>[c.date,c.bin_type])).toEqual([
    ['2027-01-08','garden'],['2027-01-09','food'],['2027-01-09','recycling'],
  ]);
  expect(options('2027-01-09')[8].collections[0].date).toBe('2027-01-09');
  expect(options('2027-03-31')).toHaveLength(2);
  expect(options('2027-04-01')).toEqual([]);
  expect(residentAdapter('E07000181',{gss_code:'E07000181',active:true})).toBeNull();
});

import {ducklingtonDay,westPicker} from '../west-oxfordshire-picker';
it('requires the Ducklington parish and district, never a shared outward code alone',()=>{
  expect(ducklingtonDay('E07000181','ox297ux','E04008282')).toBe('Thursday');
  expect(ducklingtonDay('E07000181','OX29 7AZ','Witney')).toBeUndefined();
  expect(ducklingtonDay('E07000181','OX29 7UX')).toBeUndefined();
  expect(ducklingtonDay('E07000181','OX28 4TT','E04008282')).toBeUndefined();
  expect(ducklingtonDay('E07000180','OX29 7UX','E04008282')).toBeUndefined();
});
it('only displays caddy dates common to two current printed calendars in the selected postcode',()=>{
  const now=new Date('2026-12-19T10:00Z'),pc='OX29 7UX';
  const choices=westOxfordshireOptions(pc,now).map(o=>({...o.choice,suggestedWeekday:'Thursday' as const}));
  const initial=westPicker(pc,choices,undefined,now);
  expect(initial.ids?.size).toBe(2);
  expect(initial.food.slice(0,4)).toEqual(['2026-12-24','2027-01-02','2027-01-08','2027-01-14']);
  expect(westPicker(pc,choices,'Friday',now).food.slice(0,3)).toEqual(['2026-12-28','2027-01-04','2027-01-09']);
  expect(westPicker(pc,choices,'',now).ids).toBeNull();
  expect(westPicker(pc,choices,'',now).food).toEqual([]);
  expect(westPicker(pc,choices.slice(0,7),undefined,now).food).toEqual([]);
  expect(westPicker('OX29 7AB',choices,'Thursday',now).food).toEqual([]);
  expect(westPicker(pc,choices,'Friday',new Date('2027-03-29T08:00Z')).ids).toBeNull();
  expect(westPicker(pc,choices,'Thursday',new Date('2027-04-02T08:00Z')).days).toEqual([]);
});
