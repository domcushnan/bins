import {it,expect} from 'vitest';
import {pendleOptions} from '../adapters/pendle';
const options=(date:string)=>pendleOptions('BB9 8EH',new Date(date));
const rows=options('2026-12-18');
it('keeps both zones for each weekday and honours early collections',()=>{
  expect(rows).toHaveLength(10);
  expect(rows[0].collections[0]).toMatchObject({date:'2026-12-19',colour:'grey'});
  expect(rows[5].collections[0]).toMatchObject({date:'2026-12-19',colour:'brown'});
  expect(rows[9].collections.filter(c=>c.date==='2027-01-02').map(c=>c.bin_type)).toEqual(['general','food']);
  expect(options('2026-12-20')[0].choice.display).toContain('Saturday 19 December');
  expect(options('2027-12-01')).toEqual([]);
});
it('matches weekly food to a published bin and respects garden season',()=>{
  for(const {collections} of rows){
    const dates=(t:string)=>collections.filter(c=>c.bin_type===t).map(c=>c.date);
    expect(dates('food')).toEqual([...dates('general'),...dates('recycling')].sort());
    expect(dates('garden')[0]).toMatch(/^2027-03/);
    expect(dates('garden').every(d=>dates('recycling').includes(d))).toBe(true);
    expect(dates('food')).not.toContain('2026-12-25');
    expect(dates('food')).not.toContain('2027-01-01');
  }
});
