import { expect,it } from 'vitest';
import { rossendaleOptions, matchRossendale } from '../adapters/rossendale';
const pc='BB4 6QJ';
const today=new Date('2026-12-18T12:00Z');
const choices=rossendaleOptions(pc,today);
const bins=(name:string,date:string)=>choices.find(c=>c.choice.display.endsWith(name))!.collections
  .filter(c=>c.date===date).map(c=>c.bin_type==='recycling'?c.colour:c.bin_type);
it('only lists published calendars and never rolls past March',()=>{
  expect(new Set(choices.map(c=>c.choice.uprn)).size).toBe(19);
  expect(choices.some(c=>c.choice.display.includes('Weekly 1A'))).toBe(false);
  expect(rossendaleOptions(pc,new Date('2027-04-01'))).toEqual([]);
  expect(rossendaleOptions(pc,new Date('2027-03-31'))).toHaveLength(5);
  for(const {collections} of choices){
    const days=collections.filter(c=>c.bin_type==='food').map(c=>c.date);
    expect(days).toEqual([...new Set(collections.map(c=>c.date))]);
    expect(days).not.toContain('2026-12-25');
    expect(days).not.toContain('2027-01-01');
  }
});
it('distinguishes weekly refuse from fortnightly zones and keeps holiday dates',()=>{
  expect(bins('Zone 4A','2026-12-29')).toEqual(['unknown','food']);
  expect(bins('Zone 4B','2026-12-29')).toEqual(['general','food']);
  expect(bins('Weekly 4A','2026-12-29')).toEqual(['general','unknown','food']);
  expect(bins('Zone 3A','2027-01-04')).toEqual(['general','food']);
  expect(bins('Friday · Separate paper and container weeks','2027-01-09')).toEqual(['blue','food']);
  expect(bins('Tuesday · Separate paper and container weeks','2027-01-19')).toEqual(['grey','food']);
});
it('requires the whole dated pattern and does not guess split recycling colours',()=>{
  const visits=choices.find(c=>c.choice.display.endsWith('Zone 4A'))!.collections
    .filter(c=>c.bin_type!=='food').map(c=>({...c,dateSource:'council' as const}));
  const matched=matchRossendale(pc,visits,today);
  expect(matched.filter(c=>c.bin_type==='food'&&c.dateSource==='calendar')).toHaveLength(15);
  expect(matched.filter(c=>c.bin_type==='recycling').every(c=>c.colour==='unknown')).toBe(true);
  expect(matchRossendale(pc,visits.slice(1),today)).toEqual([]);
  expect(matchRossendale(pc,[...visits,visits[0]],today)).toEqual([]);
  expect(matchRossendale(pc,visits,new Date('2027-04-01'))).toEqual([]);
});
