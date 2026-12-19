import {it,expect} from 'vitest';
import type {BinCollection} from '../types';
import {matchWeekdays} from '../weekday-calendar';
import {coverageResult} from '../coverage-window';
import {matchPendle} from '../adapters/pendle';
import {mapEvents} from '../uk-bin-day';

const now=new Date('2026-12-18T13:00:00Z');
const event=(date:string,dateSource:BinCollection['dateSource']='council'):BinCollection=>
  ({date,dateSource,bin_type:'general',colour:'grey',frequency:'weekly'});

it('never adds visits on cancelled days or changes the council holiday dates',()=>{
  const rows=[event('2026-12-18','estimate'),event('2027-01-04','holiday'),event('2027-01-22','estimate')];
  const provider=['2026-12-18','2026-12-25','2027-01-01','2027-01-22'].map(d=>event(d));
  expect(matchWeekdays('E09000019',rows,provider,now)?.map(v=>[v.date,v.dateSource])).toEqual([
    ['2026-12-18','calendar'],['2027-01-04','holiday'],['2027-01-22','calendar']]);
  expect(matchWeekdays('E09000019',rows,provider.slice(0,3),now)).toBeNull();
  expect(matchWeekdays('W06000014',rows,provider,now)).toBeNull();
  expect(matchWeekdays('E09000023',[event('2026-12-19','holiday'),event('2027-01-04','estimate')],
    [event('2026-12-21'),event('2027-01-04')],now)?.map(v=>v.date)).toEqual(['2026-12-19','2027-01-04']);
});
it('uses only the unique Pendle zone consistent with all three bin colours',()=>{
  const council='E07000122';
  const dates=[['2026-12-25','Brown Collection'],['2026-12-25','Food Waste Collection'],
    ['2027-01-01','Grey Collection'],['2027-01-08','Blue Collection']].map(([date,label])=>({date,type:{label}}));
  const visits=mapEvents({council,uprn:'12345678',dates},'12345678',now,council);
  expect(visits).toHaveLength(4);
  const get=(rows:BinCollection[])=>matchPendle('BB9 8AZ',rows,now);
  expect(get(visits.slice(0,3))).toEqual([]);
  expect(get([...visits,event('2027-01-08')])).toEqual([]);
  const calendar=get(visits);
  expect(calendar.find(x=>x.bin_type==='general')?.notes).toBe('Friday · Zone 10 calendar');
  expect(calendar.filter(x=>x.date==='2026-12-24').map(x=>x.colour)).toEqual(['brown','unknown']);
  expect(calendar.find(x=>x.date==='2027-01-02')?.colour).toBe('grey');
  expect(calendar.every(x=>x.dateSource==='calendar'&&x.date!=='2026-12-25'&&x.date!=='2027-01-01')).toBe(true);
});

it('matches Lewisham refuse and garden rounds without adding services to another home',()=>{
  const council='E09000023';
  const dates=['Food waste','Garden waste','Recycling','Refuse']
    .map(label=>({date:'2027-01-05',type:{label}}));
  const visits=mapEvents({council,uprn:'12345678',dates},'12345678',now,council);
  expect(visits.map(v=>v.bin_type).sort()).toEqual(['food','garden','general','recycling']);
  const rows=visits.map(v=>({...v,dateSource:'estimate' as const}));
  expect(matchWeekdays(council,rows,visits,now)?.map(v=>v.dateSource)).toEqual(Array(4).fill('calendar'));
  const basic=rows.filter(v=>v.bin_type==='food'||v.bin_type==='recycling');
  expect(matchWeekdays(council,basic,visits,now)).toHaveLength(2);
  expect(matchWeekdays(council,rows,visits.filter(v=>v.bin_type!=='general'),now)).toBeNull();
  expect(mapEvents({council,uprn:'12345678',dates:[...dates,{date:'2027-01-05',type:{label:'Unknown'}}]},
    '12345678',now,council)).toEqual([]);
});

it('matches the Thursday Pendle colour sequence to Zone 9 including Christmas Eve changes',()=>{
  const council='E07000122';
  const dates=[['2026-12-24','Brown Collection'],['2026-12-24','Food Waste Collection'],
    ['2026-12-31','Grey Collection'],['2027-01-07','Blue Collection']].map(([date,label])=>({date,type:{label}}));
  const visits=mapEvents({council,uprn:'12345678',dates},'12345678',now,council);
  const schedule=matchPendle('BB12 9DA',visits,now);
  expect(schedule.find(x=>x.bin_type==='general')?.notes).toBe('Thursday · Zone 9 calendar');
  expect(schedule.slice(0,6).map(x=>[x.date,x.colour])).toEqual([
    ['2026-12-23','brown'],['2026-12-23','unknown'],['2026-12-31','grey'],
    ['2026-12-31','unknown'],['2027-01-07','blue'],['2027-01-07','unknown'],
  ]);
});

it('downgrades Pendle when a three-colour household match is no longer possible',()=>{
  const result=(day:string)=>coverageResult('E07000122','verified',day);
  expect(result('2027-11-12')).toBe('verified');
  expect(result('2027-11-13')).toBe('calendar');
  expect(result('2027-11-26')).toBe('calendar');
  expect(result('2027-11-27')).toBe('unresolved');
});
