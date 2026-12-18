import {expect,it} from 'vitest';
import {standardWeeks} from '../adapters/standard-weeks';
import {coverageResult} from '../coverage-window';
import {collectionLabel} from '../collection-label';

it.each([
  ['E07000137','LN11 8EP',20],['E06000006','WA7 5XF',10],['E07000117','BB11 4JW',10],
] as const)('keeps %s cycles stable and never guesses a holiday change',(code,pc,count)=>{
  const initial=standardWeeks(code,pc,new Date('2026-12-18'));
  expect(initial).toHaveLength(count);
  for(const stamp of ['2026-12-19','2027-01-10','2027-01-12','2027-01-21']){
    const rows=standardWeeks(code,pc,new Date(stamp));
    expect(new Set(rows.map(r=>r.choice.uprn)).size).toBe(count);
    for(const row of rows){
      expect(row.collections.every(c=>c.date>='2027-01-11' && c.date>=stamp && c.dateSource==='estimate' && collectionLabel(code,c).includes('estimated'))).toBe(true);
      expect(row.collections.filter(c=>c.bin_type==='food')).toHaveLength(6);
      const before=initial.find(a=>a.choice.uprn===row.choice.uprn)!;
      expect(before.collections.filter(c=>c.date===row.collections[0].date)).toEqual(row.collections.filter(c=>c.date===row.collections[0].date));
    }
  }
  expect(standardWeeks(code,pc,new Date('2027-03-26'))).toEqual([]);
  expect(coverageResult(code,'estimates','2027-03-26')).toBe('unresolved');
});
it('distinguishes both recycling visits when black bins have the same dates',()=>{
  const rows=standardWeeks('E07000137','LN11 8EP',new Date('2026-12-18'));
  const sequence=(i:number)=>rows[i].collections.filter(c=>c.bin_type!=='food').map(c=>c.colour);
  expect(sequence(0)).toEqual(['grey','black','purple','black','grey','black']);
  expect(sequence(2)).toEqual(['purple','black','grey','black','purple','black']);
});
