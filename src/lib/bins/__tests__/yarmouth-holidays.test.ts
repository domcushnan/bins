import {expect,it} from 'vitest';
import {yarmouthOptions} from '../adapters/yarmouth-holidays';
it('moves first visits earlier and only New Year Friday later',()=>{
  const on=(d:string)=>yarmouthOptions('NR30 2NW',new Date(d+'T12:00Z'));
  const all=on('2026-12-18');
  expect(all).toHaveLength(8);
  for(const [i,r] of all.entries()){
    expect(r.collections.map(c=>c.date.slice(-2)).join(' ')).toBe(['21 29','22 30','23 31','24 02'][i>>1]);
    expect(r.collections.map(c=>c.colour)).toEqual(i%2?['green','black']:['black','green']);
  }
  expect(on('2027-01-02').map(r=>r.collections.length)).toEqual([1,1]);
  expect(on('2027-01-03')).toEqual([]);
});
