import {it,expect} from 'vitest';
import {mapEvents} from '../uk-bin-day';
import {collectionLabel} from '../collection-label';

const council='E07000033',uprn='12345678';
const feed=[['2026-12-23','Burgundy'],['2026-12-23','Green'],['2026-12-30','Black'],
  ['2027-01-06','Burgundy'],['2027-01-06','Green'],['2027-01-13','Black']];
function parse(input=feed,today='2026-12-18',zone:string='B'){
  const dates=input.map(([date,colour])=>({date,type:{label:colour+' Bin'}}));
  return mapEvents({council,uprn,dates},uprn,new Date(today+'T10:00Z'),council,zone);
}
it('requires the Bolsover B sequence and labels published changes separately',()=>{
  const visits=parse();
  expect(visits.map(c=>[c.date,collectionLabel(council,c),c.dateSource])).toEqual([
    ['2026-12-22','Burgundy recycling bin','holiday'],['2026-12-22','Food waste caddy','holiday'],
    ['2026-12-29','Black rubbish bin','holiday'],['2026-12-29','Food waste caddy','holiday'],
    ['2027-01-06','Burgundy recycling bin','council'],['2027-01-06','Extra black bin','holiday'],
    ['2027-01-13','Black rubbish bin','council'],
  ]);
  expect(parse(feed.slice(0,-1))).toEqual([]);
  expect(parse([...feed,['2027-01-05','Black']])).toEqual([]);
  expect(parse([...feed,['2026-12-23','Black']])).toEqual([]);
  expect(parse([...feed,['2027-01-13','Unrecognised']])).toEqual([]);
});
it('avoids double shifts, expired visits and duplicate extras',()=>{
  const shifted=feed.map(([d,c])=>[d==='2026-12-23'?'2026-12-22':d==='2026-12-30'?'2026-12-29':d,c]);
  expect(parse(shifted)).toEqual(parse());
  expect(parse([...shifted,['2027-01-06','Black'],['2026-12-22','Brown']])).toHaveLength(7);
  expect(parse(feed,'2026-12-23')[0].date).toBe('2026-12-29');
  expect(parse(feed,'2027-01-07')).toHaveLength(1);
  expect(parse([['2027-02-25','Green'],['2027-03-11','Green']],'2027-02-01')).toHaveLength(1);
});
it('requires the calendar choice and handles northern caddy-only week',()=>{
  const fri=[['2026-12-18','Black'],['2026-12-25','Burgundy'],['2026-12-25','Green'],
    ['2027-01-01','Black'],['2027-01-08','Burgundy'],['2027-01-08','Green']];
  expect(parse(fri,'2026-12-18','A').map(v=>[v.date,v.bin_type])).toEqual([
    ['2026-12-18','general'],['2026-12-24','food'],['2026-12-31','food'],
    ['2026-12-31','general'],['2026-12-31','recycling'],
  ]);
  expect(parse(feed,'2026-12-18','')).toEqual([]);
  expect(parse(feed,'2026-12-18','A').map(v=>v.date)).toEqual(['2026-12-22','2026-12-29','2026-12-29','2026-12-29']);
  expect(parse([...fri,['2027-01-07','Black']],'2026-12-18','A')).toEqual([]);
});
