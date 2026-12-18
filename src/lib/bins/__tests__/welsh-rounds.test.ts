import {expect,it} from 'vitest';
import {refuseChoices,roundCollections} from '../welsh-rounds';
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
  expect(roundCollections('W06000023',0,'',now)).toEqual([]);
});
