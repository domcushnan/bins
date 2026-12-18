import {it,expect} from 'vitest';
import {blackburnChoices} from '../adapters/blackburn-rounds';
import {residentAdapter} from '../adapters/alternating-rounds';

const now=new Date('2026-12-18T12:00Z');
const selected=(pc:string)=>blackburnChoices(pc,now).filter(o=>o.address.uprn.startsWith('bwd-home-'));

it('matches checked homes only and preserves two different Monday cycles',()=>{
  const a=selected('BB1 8NW'),b=selected('BB2 7DT'),c=selected('BB1 9SX');
  for(const homes of [a,b,c]){
    expect(homes).toHaveLength(1);
    expect(homes[0].collections).toHaveLength(48);
    expect(homes[0].collections.filter(e=>e.bin_type==='food').every(e=>e.dateSource==='calendar')).toBe(true);
  }
  expect(a[0].collections).toEqual(b[0].collections);
  expect(a[0].address.uprn).not.toBe(b[0].address.uprn);
  expect(a[0].collections[0]).toMatchObject({date:'2026-12-21',colour:'grey'});
  expect(c[0].collections[0]).toMatchObject({date:'2026-12-21',colour:'blue'});
  expect(selected('BB3 1HG')[0].collections).toHaveLength(46);
  expect(selected('BB1 5AZ')).toEqual([]);
});
it('never identifies a round by weekday alone or extends a calendar',()=>{
  const rows=blackburnChoices('BB1 5AZ',now);
  expect(new Set(rows.map(o=>o.address.display)).size).toBe(3);
  for(const row of rows)for(const c of ['grey','blue','burgundy'])expect(row.address.display).toContain(c);
  expect(blackburnChoices('BB1 5AZ',new Date('2027-05-27'))).toEqual([]);
  expect(blackburnChoices('BB1 8NW',new Date('2027-06-01'))).toEqual([]);
  expect(residentAdapter('E06000008',{gss_code:'E06000008',active:false,notes:'Disabled'})).toBeNull();
});
