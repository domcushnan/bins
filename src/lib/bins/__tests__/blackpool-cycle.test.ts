import {expect,it} from 'vitest';
import {blackpoolCycle} from '../blackpool-cycle';
import {collectionLabel} from '../collection-label';
import type {BinCollection} from '../types';

const day='2026-12-18';
const pair=(date:string,colour:string):BinCollection[]=>[
  {date,colour:'unknown',bin_type:'food',frequency:'unknown',dateSource:'council'},
  {date,colour,bin_type:colour==='grey'?'general':'recycling',frequency:'unknown',dateSource:'council'},
];
const rows=[...pair('2026-12-22','brown'),...pair('2026-12-30','blue')];
it('reverses holiday moves before completing the observed three-week sequence',()=>{
  const result=blackpoolCycle(rows,day);
  expect(result.filter(c=>c.bin_type!=='food').map(c=>[c.date,c.colour])).toEqual([
    ['2027-01-06','grey'],['2027-01-13','brown'],['2027-01-20','blue'],['2027-01-27','grey'],
    ['2027-02-03','brown'],['2027-02-10','blue'],['2027-02-17','grey'],['2027-02-24','brown'],
    ['2027-03-03','blue'],['2027-03-10','grey'],['2027-03-17','brown']]);
  expect(result.filter(c=>c.bin_type==='food').map(c=>c.date)).toEqual(result.filter(c=>c.bin_type!=='food').map(c=>c.date));
  expect(result.every(c=>c.dateSource==='estimate' && collectionLabel('E06000009',c).includes('estimated'))).toBe(true);
  expect(rows).toHaveLength(4);
});
it('does not assume the order of recycling lids or alter provider ambiguity',()=>{
  const other=[...pair('2026-12-23','grey'),...pair('2026-12-31','brown')];
  other[1].colour='unknown';
  other[1].notes='Grey bin or red sack';
  expect(blackpoolCycle(other.reverse(),day)[0]).toMatchObject({date:'2027-01-07',colour:'blue'});
  expect(other[2].notes).toBe('Grey bin or red sack');
});
it('skips incomplete, stale, duplicate, unsupported and disrupted rounds',()=>{
  for(const candidate of [rows.slice(1),[...rows,rows[0]],rows.map(c=>({...c,dateSource:'estimate' as const})),
    ...['2026-12-29','2026-12-31','2027-01-06','2026-12-32'].map(date=>[...rows.slice(0,2),...pair(date,'blue')]),
    ...['brown','green'].map(colour=>[...rows.slice(0,2),...pair('2026-12-30',colour)])]){
    expect(blackpoolCycle(candidate,day)).toEqual([]);
  }
  expect(blackpoolCycle(rows,'2026-12-23')).toEqual([]);
  expect(blackpoolCycle([...pair('2027-03-12','grey'),...pair('2027-03-19','blue')],day)).toEqual([]);
});
it('moves Friday to Saturday and then resumes regular Fridays',()=>{
  const result=blackpoolCycle([...pair('2026-12-18','brown'),...pair('2026-12-24','blue')],day);
  expect(result[0].date).toBe('2027-01-02');
  expect(result[2].date).toBe('2027-01-08');
});

it('caps late rotations before Good Friday without guessing Easter changes',()=>{
  const visits=blackpoolCycle([...pair('2027-02-18','blue'),...pair('2027-02-25','brown')],day);
  expect(visits.filter(c=>c.bin_type!=='food').map(c=>c.date)).toEqual(['2027-03-04','2027-03-11','2027-03-18','2027-03-25']);
  expect(visits.every(c=>c.dateSource==='estimate')).toBe(true);
});
