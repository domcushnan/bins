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
  expect(coverageResult(code,'verified','2026-12-28')).toBe('verified');
  expect(coverageResult(code,'verified','2026-12-29')).toBe('partial');
});

it('preserves the documented paper and food move after Christmas Eve only with both source dates',()=>{
  const input={uprn:'12345678',council:code,dates:[event('2026-12-24','Refuse'),event('2027-01-15','Recycling')]};
  const lookup=(day:string,dates=input.dates)=>mapEvents({...input,dates},input.uprn,new Date(day+'T10:00Z'),code);
  for(const day of ['2026-12-25','2027-01-01','2027-01-02']){
    const rows=lookup(day);
    expect(rows.map(c=>[c.date,c.bin_type])).toEqual([
      ['2027-01-02','recycling'],['2027-01-02','food'],['2027-01-15','recycling'],['2027-01-15','food'],
    ]);
    expect(lookup(day,input.dates.slice(1)).some(c=>c.dateSource==='holiday')).toBe(false);
    expect(lookup(day,[...input.dates,event('2027-01-07','Refuse')]).some(c=>c.dateSource==='holiday')).toBe(false);
  }
  expect(lookup('2027-01-03').map(c=>c.date)).toEqual(['2027-01-15','2027-01-15']);
});

it('distinguishes lid colours from bin colours and leaves unclassified recycling unlabelled',async()=>{
  const {standardContainers}=await import('../containers');
  const rows=check();
  const equipment=rows.map(r=>standardContainers(code,r)[0]);
  expect(equipment[0]).toMatchObject({kind:'bin',colour:'black'});
  expect(equipment[1]).toMatchObject({kind:'caddy',colour:null,lid:'orange'});
  expect(equipment[2]).toMatchObject({kind:'bin',colour:null,lid:'purple'});
  expect(equipment[3]).toEqual(equipment[1]);
  expect(equipment[4]).toBeUndefined();
  expect(equipment[5]).toMatchObject({kind:'bin',colour:null,lid:'blue'});
  expect(standardContainers(code,{...rows[5],colour:'unknown'})).toEqual([]);
});

it('uses the extra PE11 refuse listing once and retires the equivalent projection',()=>{
  const input={uprn:'12345678',council:code,dates:[event('2026-12-19','Refuse'),event('2027-01-04','Refuse'),
    event('2027-01-11','Recycling'),event('2027-01-14','Garden')]};
  const today=mapEvents(input,input.uprn,new Date('2026-12-19'),code);
  expect(today.filter(c=>c.colour==='black').map(c=>c.date)).toEqual(['2026-12-19','2027-01-04']);
  expect(southHollandGaps(today,'2026-12-19').map(v=>v.date)).toEqual(['2026-12-28']);
  const later=mapEvents(input,input.uprn,new Date('2026-12-20'),code);
  expect(later[0]).toMatchObject({date:'2027-01-04',colour:'black',dateSource:'council'});
  expect(later.find(c=>c.bin_type==='recycling')?.colour).toBe('blue');
  const friday=check(undefined,undefined,[event('2027-01-08','Refuse')]);
  expect(friday.filter(c=>c.date==='2027-01-02')).toHaveLength(2);
  expect(southHollandGaps(friday,'2026-12-19')).toEqual([]);
});

it('retains a labelled round estimate after the earlier black date passes, without inferring one from unlabelled dates',()=>{
  const later=check('2026-12-19','2027-01-11',[event('2027-01-04','Refuse')]).filter(e=>e.date>'2026-12-19');
  expect(southHollandGaps(later,'2026-12-20').map(v=>v.date)).toEqual(['2026-12-28']);
  expect(southHollandGaps(later.map(c=>({...c,colour:'unknown'})),'2026-12-20')).toEqual([]);
});

it('requires the checked Monday home and both January services for the independently confirmed paper day',async()=>{
  const {southHollandVisits}=await import('../south-holland');
  const {standardContainers}=await import('../containers');
  const full=check('2026-12-19','2027-01-11',[event('2027-01-04','Refuse')]);
  const later=full.filter(c=>c.date>'2026-12-19');
  for(const visits of [full,later]){
    const rows=southHollandVisits(visits,true);
    expect(southHollandVisits(rows,true)).toEqual(rows);
    const actual=rows.filter(c=>c.date==='2026-12-28');
    expect(actual.map(c=>[c.bin_type,c.colour,c.dateSource])).toEqual([
      ['recycling','purple','calendar'],['food','orange','calendar']]);
    expect(actual.map(c=>standardContainers(code,c)[0]?.lid)).toEqual(['purple','orange']);
    expect(southHollandGaps(rows,'2026-12-19')).toEqual([]);
    expect(southHollandVisits(visits,false).some(c=>c.date==='2026-12-28')).toBe(false);
  }
  for(const visits of [full.filter(c=>c.date!=='2027-01-04'),later.filter(c=>c.date!=='2027-01-11'),
    [...later,{...later[0],date:'2027-01-05'}],check('2026-12-21','2027-01-12',[event('2027-01-05','Refuse')])]){
    expect(southHollandVisits(visits,true).some(c=>c.date==='2026-12-28')).toBe(false);
  }
});
