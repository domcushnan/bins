import {expect,it} from 'vitest';
import {roundOptions,alternatingRounds} from '../adapters/alternating-rounds';
import {jointService} from '../shared-service';
import {buildCalendar} from '../accounts/ics';

const today=new Date('2026-12-18T09:00:00Z');
const havant='E07000090',rutland='E06000017';
it('keeps the Havant Friday round across the bank holiday and avoids inventing a food subscription',()=>{
  const rows=roundOptions(havant,'PO9 3JP',today);
  expect(rows).toHaveLength(20);
  const north=rows.find(r=>r.address.startsWith('North calendar · Friday') && r.choice.uprn.endsWith('-bins'))!;
  expect(north.collections.map(c=>[c.date,c.bin_type,c.dateSource]).slice(0,5)).toEqual([
    ['2026-12-18','recycling','estimate'],['2026-12-28','general','holiday'],
    ['2027-01-04','recycling','holiday'],['2027-01-09','general','holiday'],['2027-01-15','recycling','estimate'],
  ]);
  const next=roundOptions(havant,'PO9 3JP',new Date('2026-12-27')).find(r=>r.choice.uprn===north.choice.uprn)!;
  expect(next.collections[0]).toEqual(north.collections[1]);
  expect(next.choice.display).toContain('Recycling on 18 December');
  expect(rows.find(r=>r.address.startsWith('South calendar · Friday') && r.choice.uprn.endsWith('-food'))!.collections
    .filter(c=>c.date==='2026-12-28').map(c=>c.bin_type)).toEqual(['recycling','food']);
});
it('moves Rutland Monday earlier and distinguishes normal weeks in the calendar export',()=>{
  const row=roundOptions(rutland,'LE15 6QT',today)[0];
  expect(row.choice.display).toContain('Grey recycling on 14 December');
  expect(row.collections.slice(0,2).map(c=>[c.date,c.bin_type])).toEqual([['2026-12-19','general'],['2026-12-19','food']]);
  const result=buildCalendar({code:rutland,council:'Rutland',collections:row.collections,
    siteUrl:'https://example.org',uidSeed:'test',now:today}).replace(/\r\n /g,'');
  expect(result).toContain('6:30am');
  expect(result).not.toContain('7am');
  expect(result).toContain('Holiday timetable');
  expect(result).toContain('(estimated)');
  expect(result).not.toContain('DTSTART;VALUE=DATE:20261221');
});
it('rejects unrelated choices and respects administrative disablement',async()=>{
  const adapter=alternatingRounds(havant);
  expect(await adapter.lookupSelection!('PO9 3JP','unrelated')).toBeNull();
  expect(roundOptions(havant,'PO9 3JP',new Date('2027-12-24'))).toEqual([]);
  for(const code of [rutland,havant]) expect(jointService(code,{active:false,notes:'Disabled'})).toBe(false);
});
