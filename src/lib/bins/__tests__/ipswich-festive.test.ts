import {expect,it} from 'vitest';
import {ipswichOptions,ipswichPlan} from '../adapters/ipswich-festive';
const now=new Date('2026-12-18T09:00:00Z');
it.each([
  ['IP1 5BT',51,'2026-12-22','blue'],['IP3 9UN',47,'2026-12-24','green'],
  ['IP3 8RQ',46,'2026-12-24','green'],['IP2 9NF',57,'2026-12-18','green'],['IP2 0TN',52,'2026-12-18','green'],
])('shows stored street dates and keeps manual choices separate for %s',(pc,count,first,lid)=>{
  const options=ipswichOptions(String(pc),now);
  const homes=options.filter(o=>o.address.uprn.startsWith('ip27-home-'));
  expect(homes).toHaveLength(Number(count));
  expect(new Set(homes.map(o=>o.address.uprn)).size).toBe(count);
  const events=homes[0].collections;
  expect(events[0].date).toBe(first);
  expect(events.some(e=>e.date>='2026-12-29'&&e.date<='2027-01-02'&&e.colour===lid)).toBe(true);
  expect(events.some(e=>e.bin_type==='garden'&&e.date<'2027-01-08')).toBe(false);
  expect(events.every(e=>e.dateSource==='calendar')).toBe(true);
});
it('does not assign a nearby home and expires the printed weekdays individually',()=>{
  const choices=ipswichOptions('IP4 2AE',now);
  expect(choices).toHaveLength(4);
  expect(choices.map(c=>c.collections[0].date)).toEqual(['2026-12-22','2026-12-23','2026-12-24','2026-12-28']);
  expect(ipswichOptions('IP4 2AE',new Date('2027-01-01'))).toHaveLength(1);
  expect(ipswichOptions('IP4 2AE',new Date('2027-01-03'))).toEqual([]);
  expect(ipswichOptions('IP1 5BT',new Date('2027-01-15'))).toEqual([]);
  expect(ipswichPlan({active:false,notes:'Disabled'})).toBe(false);
});
