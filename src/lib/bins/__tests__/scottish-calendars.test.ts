import { expect, it } from 'vitest';
import { dundeeGrid, dundeeVisits } from '../adapters/dundee';
import { midlothianDates } from '../adapters/midlothian';
import { jointService } from '../shared-service';

it('separates Dundee recycling streams and applies the festive changes by bin', () => {
  expect(dundeeVisits('2027-02-01','MPF').map(e=>e.colour)).toEqual(['burgundy','blue','unknown']);
  expect(dundeeVisits('2026-12-25','RMPF').map(e=>[e.colour,e.date,e.dateSource])).toEqual([
    ['grey','2026-12-29','holiday'],['burgundy','2026-12-31','holiday'],['blue','2026-12-30','holiday'],
  ]);
  expect(dundeeVisits('2027-01-01','F')).toEqual([]);
  expect(dundeeVisits('2027-01-01','R')[0].date).toBe('2027-01-05');
  expect(()=>dundeeGrid([{s:'Ref: 2026 - Number 96',x:0,y:0}],2027,'97')).toThrow();
  expect(()=>dundeeVisits('2027-03-04','Q')).toThrow();
});
const header='Mon Tue Wed Thu Fri Sat Sun'.split(' ');
const now=new Date('2026-12-18');
it('uses the Midlothian grid with both markers and skips cancelled holiday services',()=>{
  const dates=midlothianDates([[['December 2026'],header,
    ['','1','2','3','4','5','6'],['7','8','9','10','11','12','13'],['14','15','16','17','Fd','19','20'],
    ['21','22','23','RdBl','Fd','26','27'],['GyFd','29','30','Gn','','','']],
    [['January 2027'],header,['','','','','GnRdFd','2','3'],['FdBl','5','6','RdGy','Fd','9','10']]],now);
  expect(dates.map(e=>[e.date,e.bin_type])).toEqual([
    ['2026-12-18','food'],['2026-12-24','glass'],['2026-12-24','recycling'],['2026-12-27','food'],
    ['2026-12-28','general'],['2026-12-31','recycling'],['2027-01-03','recycling'],['2027-01-03','food'],
    ['2027-01-07','glass'],['2027-01-07','general'],['2027-01-08','food'],
  ]);
  expect(dates.filter(e=>e.dateSource==='holiday')).toHaveLength(3);
  expect(()=>midlothianDates([[['January 2027'],header,['','','','','2','3','4']]],now)).toThrow();
});
it('respects changes to the old Midlothian configuration',()=>{
  const code='S12000019';
  const row={gss_code:code,active:false,adapter_type:'custom',scrape_status:'planned',last_success:null,
    last_scraped:'2026-05-24T19:39:31.674+00:00',notes:'Granicus login portal (my.midlothian.gov.uk) requires authentication; Jadu directory not publicly accessible'};
  expect(jointService(code,row)).toBe(true);
  expect(jointService(code,{...row,notes:'paused'})).toBe(false);
});
