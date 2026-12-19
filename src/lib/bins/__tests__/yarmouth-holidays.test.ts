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

it('matches a known December bin to the opposite Christmas colour without changing the option id',()=>{
  const all=yarmouthOptions('NR31 0BL',new Date('2026-12-19T12:00Z'));
  expect(all).toHaveLength(8);
  for(const [i,{choice,collections}] of all.entries()){
    const day=['Tuesday','Wednesday','Thursday','Friday'][i>>1];
    expect(choice.usualWeekday).toBe(day);
    expect(choice.otherBinDate).toBe((i%2?'Black':'Green')+' due '+(15+(i>>1))+' Dec');
    expect(choice.uprn).toBe('gy26-NR310BL-'+day+'-'+(i%2?'green':'black'));
    expect(choice.weekdayPreview).toEqual(collections);
  }
  const last=yarmouthOptions('NR31 0BL',new Date('2027-01-02T01:00Z'));
  expect(last.map(o=>o.choice.weekdayPreview)).toMatchObject([
    [{date:'2027-01-02',colour:'green'}],[{date:'2027-01-02',colour:'black'}],
  ]);
});
