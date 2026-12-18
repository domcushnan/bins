import {expect,it} from 'vitest';
import {enfieldOptions} from '../adapters/enfield-holidays';
it('applies the published changes only to the selected order of bins',()=>{
  const on=(date:string)=>enfieldOptions('EN1 3UL',new Date(date+'T12:00Z'));
  const all=on('2026-12-18');
  expect(all).toHaveLength(10);
  const days=['29 05','30 06','31 07','24 02 08','28 04 09'];
  all.forEach(({collections},i)=>{
    expect(collections.filter(c=>c.bin_type==='food').map(c=>c.date.slice(-2)).join(' ')).toBe(days[Math.floor(i/2)]);
    expect(collections[0].bin_type).toBe(i%2?'recycling':'general');
    expect(collections[2].bin_type).toBe(i%2?'general':'recycling');
  });
  expect(on('2027-01-09')).toHaveLength(2);
  expect(on('2027-01-10')).toEqual([]);
});
