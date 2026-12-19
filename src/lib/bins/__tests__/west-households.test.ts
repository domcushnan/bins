import {expect,it} from 'vitest';
import {westHomeOptions} from '../adapters/west-households';
import {coverageResult} from '../coverage-window';
import {standardContainers} from '../containers';
import {collectionLabel} from '../collection-label';

it.each([['OX28 5NG','Thursday2','2026-12-24','2027-03-25'],['OX7 3ST','Tuesday2','2026-12-22','2027-03-30']])('offers one checked address alongside all calendars for %s',(pc,id,first,last)=>{
  const now=new Date('2026-12-19T12:00Z');
  const [home,...other]=westHomeOptions(pc,now);
  expect(home.choice.uprn).toMatch(/^wo26-home-/);
  expect(other).toHaveLength(10);
  expect(home.collections).toEqual(other.find(o=>o.choice.uprn.endsWith(id))?.collections);
  expect(home.collections.filter(c=>c.date===first).map(c=>c.bin_type)).toEqual(['food','general']);
  expect(home.collections.at(-1)?.date).toBe(last);
  expect(westHomeOptions(pc,new Date(Date.parse(last)+86400000)).some(o=>o.choice.uprn===home.choice.uprn)).toBe(false);
  expect(westHomeOptions('OX28 5NL',now).some(o=>o.choice.uprn===home.choice.uprn)).toBe(false);
  const blue=home.collections.find(c=>c.bin_type==='recycling')!;
  expect(collectionLabel('E07000181',blue)).toContain('Blue-lidded');
  expect(standardContainers('E07000181',blue).map(b=>[b.kind,b.lid])).toEqual([['bin','blue'],['box',undefined]]);
});
it('expires the last mapped West Oxfordshire services before the manual calendar',()=>{
  const at=(d:string)=>coverageResult('E07000181','verified',d);
  expect(at('2027-03-23')).toBe('verified');
  expect(at('2027-03-24')).toBe('partial');
  expect(at('2027-03-31')).toBe('calendar');
  expect(at('2027-04-01')).toBe('unresolved');
});
