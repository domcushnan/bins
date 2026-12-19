import {expect,it} from 'vitest';
import {bridgendNextWeek,refuseChoices,roundCollections} from '../welsh-rounds';
const den='W06000004', br='W06000013';
const now=new Date('2026-12-18T08:00Z');
it('uses the published changes for each weekday, without assuming a refuse phase',()=>{
  for(const [code,dates] of [[den,['19','21','22','23','18']],[br,['21','22','23','24','18']]] as const){
    dates.forEach((d,i)=>{
      const rows=roundCollections(code,i,'',now);
      expect(rows[0].date).toBe('2026-12-'+d);
      expect(rows.every(r=>r.bin_type!=='general')).toBe(true);
      expect(rows.some(r=>r.date==='2026-12-25'||r.date==='2027-01-01')).toBe(false);
    });
  }
});
it('anchors fortnightly bags to the normal Friday after both Sunday changes',()=>{
  const friday=(date:string)=>roundCollections(br,4,date,now).filter(r=>r.bin_type==='general').map(r=>r.date);
  expect(friday('2026-12-11')).toEqual(['2026-12-27','2027-01-08','2027-01-22']);
  expect(friday('2026-12-04')).toEqual(['2026-12-18','2027-01-03','2027-01-15']);
  expect(friday('weekly')).toEqual([]);
});
it('distinguishes four-week bins from weekly sacks and honours an early collection',()=>{
  const after=new Date('2026-12-20');
  expect(refuseChoices(den,0,after)[0].value).toBe('2026-12-19');
  expect(roundCollections(den,0,'2026-12-19',after).filter(r=>r.bin_type==='general').map(r=>r.date)).toEqual(['2027-01-18']);
  const rows=roundCollections(den,4,'weekly',now).filter(r=>r.bin_type==='general');
  expect(rows).toHaveLength(6);
  expect(rows.slice(1,3).map(r=>[r.date,r.dateSource])).toEqual([['2026-12-24','holiday'],['2027-01-02','holiday']]);
  expect(roundCollections(den,4,'',new Date('2027-02-01'))).toEqual([]);
  expect(roundCollections('W06000099',0,'',now)).toEqual([]);
});
it('does not invent a Powys New Year collection or shift the three-week cycle',()=>{
  const code='W06000023';
  const rows=roundCollections(code,4,'2026-12-11',now);
  expect(rows.filter(c=>c.bin_type==='general').map(c=>c.date)).toEqual(['2027-01-22']);
  expect(rows.some(c=>c.date==='2026-12-27' && c.dateSource==='holiday')).toBe(true);
  expect(rows.some(c=>c.date>='2027-01-01' && c.date<='2027-01-03')).toBe(false);
  expect(roundCollections(code,4,'2026-12-04',now).filter(c=>c.bin_type==='general').map(c=>c.date))
    .toEqual(['2026-12-27','2027-01-15']);
  expect(roundCollections(code,4,'',now).some(c=>c.bin_type==='general')).toBe(false);
  expect(roundCollections(code,0,'',now)[0].date).toBe('2026-12-21');
});

it.each([
  ['2026-12-21','2026-12-28'],['2026-12-22','2026-12-29'],['2026-12-23','2026-12-30'],
  ['2026-12-24','2026-12-31'],['2026-12-27','2027-01-03'],
])('keeps the Bridgend weekly reminder on the published round after %s',(date,next)=>{
  const row={bin_type:'recycling' as const,colour:'unknown',frequency:'unknown' as const,date,dateSource:'council' as const};
  const food={...row,bin_type:'food' as const,dateSource:'calendar' as const,colour:'brown',notes:'Food caddy (kerbside reminder)'};
  const rows=[row,food,{...row,bin_type:'general' as const,date:next}];
  expect(bridgendNextWeek(rows,date).map(c=>[c.bin_type,c.date,c.dateSource])).toEqual([
    ['recycling',next,'calendar'],['food',next,'calendar'],
  ]);
  expect(bridgendNextWeek([row,{...food,dateSource:'council'}],date).map(c=>c.bin_type)).toEqual(['recycling']);
  expect(bridgendNextWeek([...rows,{...row,date:next}],date)).toEqual([]);
  expect(bridgendNextWeek(rows,next)).toEqual([]);
  expect(bridgendNextWeek([{...row,dateSource:'estimate'}],date)).toEqual([]);
  expect(bridgendNextWeek([{...row,date:next}],date)).toEqual([]);
});
