import {it,expect} from 'vitest';
import {mapEvents} from '../uk-bin-day';
import {collectionLabel} from '../collection-label';

const council='E07000033',uprn='12345678';
const feed=[['2026-12-23','Burgundy'],['2026-12-23','Green'],['2026-12-30','Black'],
  ['2027-01-06','Burgundy'],['2027-01-06','Green'],['2027-01-13','Black']];
function parse(input=feed,today='2026-12-18'){
  const dates=input.map(([date,colour])=>({date,type:{label:colour+' Bin'}}));
  return mapEvents({council,uprn,dates},uprn,new Date(today+'T10:00Z'),council);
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
