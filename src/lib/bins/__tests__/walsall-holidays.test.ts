import {expect,it} from 'vitest';
import {walsallOptions} from '../adapters/walsall-holidays';
it('includes the early Saturday once per service, with the published return dates',()=>{
  const on=(day:string)=>walsallOptions('WS4 1QZ',new Date(day+'T10:00Z'));
  const rows=on('2026-12-19');
  expect(rows.map(r=>r.collections.map(c=>c.date))).toEqual([
    ['2026-12-19','2026-12-19','2027-01-08','2027-01-08'],
    ['2027-01-02','2027-01-02','2027-01-15','2027-01-15'],
  ]);
  expect(on('2026-12-20')[0].collections.map(c=>c.bin_type)).toEqual(['general','recycling']);
  expect(on('2027-01-09')).toHaveLength(1);
  expect(on('2027-01-16')).toHaveLength(0);
});
