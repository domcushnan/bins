import {it,expect} from 'vitest';
import {mapEvents} from '../uk-bin-day';
import {collectionLabel} from '../collection-label';
import {southHollandGaps} from '../south-holland';
import {coverageResult} from '../coverage-window';

const code='E07000140';
const event=(date:string,label:string)=>({date,type:{label}});
function check(black='2026-12-24',blue='2027-01-15',extra:ReturnType<typeof event>[]=[]){
  const input={uprn:'12345678',council:code,dates:[event(black,'Refuse'),event('2027-01-13','Garden'),event(blue,'Recycling'),...extra]};
  return mapEvents(input,input.uprn,new Date('2026-12-18T12:00Z'),code);
}
it('uses the council Friday move and keeps the intervening estimate out of the schedule',()=>{
  const visits=check();
  expect(visits.map(e=>[e.date,e.bin_type,e.dateSource])).toEqual([
    ['2026-12-24','general','council'],['2026-12-24','food','calendar'],
    ['2027-01-02','recycling','holiday'],['2027-01-02','food','holiday'],
    ['2027-01-13','garden','council'],['2027-01-15','recycling','council'],['2027-01-15','food','calendar'],
  ]);
  expect(collectionLabel(code,visits[2])).toContain('Paper and card');
  expect(collectionLabel(code,visits[5])).toContain('Mixed recycling');
  expect(southHollandGaps(visits,'2026-12-18').map(g=>g.date)).toEqual(['2027-01-08']);
  expect(southHollandGaps(visits,'2027-01-09')).toEqual([]);
});
it.each([
  ['19','11','28','04'],['21','12','29','05'],['22','13','30','06'],['23','14','31','07'],
])('does not transfer the Friday change to 2026-12-%s', (b,r,p,n)=>{
  const visits=check('2026-12-'+b,'2027-01-'+r);
  expect(visits).toHaveLength(5);
  expect(southHollandGaps(visits,'2026-12-18').map(g=>g.date)).toEqual(['2026-12-'+p,'2027-01-'+n]);
});
it('leaves ambiguous, different and more complete rounds alone',()=>{
  for(const visits of [check('2026-12-23'),check(undefined,undefined,[event('2027-01-02','Food waste')]),
    check(undefined,undefined,[event('2027-01-02','Recycling')])]){
    expect(visits.some(e=>e.dateSource==='holiday')).toBe(false);
    expect(southHollandGaps(visits,'2026-12-18')).toEqual([]);
  }
  expect(coverageResult(code,'verified','2026-12-24')).toBe('verified');
  expect(coverageResult(code,'verified','2026-12-25')).toBe('partial');
});
