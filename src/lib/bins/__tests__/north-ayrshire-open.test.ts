import {expect,it} from 'vitest';
import {asOf,northDates,northOptions} from '../north-ayrshire-open';
import data from '../north-ayrshire-data.json';

it('respects the mainland holiday moves and brown pause',()=>{
  const rows=northDates(['2A','2026-12-25','2027-01-01','2026-12-22','2026-12-28'],'2026-12-18');
  expect(rows.map(r=>[r.colour,r.date,r.dateSource])).toEqual([
    ['purple','2026-12-22','council'],['grey','2026-12-27','holiday'],['blue','2027-01-03','holiday'],
  ]);
  expect(northDates(['Arran','2026-12-28','2026-12-21',null,null],'2026-12-18')[0].notes).toContain('Mixed recycling');
});
it('offers distinct, nearby points only for the correct authority and current snapshot',()=>{
  const [y,x]=data.points.split(';',1)[0].split(',').map(Number);
  const match={latitude:y/1e6,longitude:x/1e6,gss_code:'S12000021',postcode:'ZZ1 1ZZ',council_name:'North Ayrshire'};
  const now=new Date(asOf);
  const options=northOptions(match,now);
  expect(options[0].distance).toBe(0);
  expect(options.length).toBeLessThanOrEqual(250);
  expect(new Set(options.map(o=>o.address.uprn)).size).toBe(options.length);
  expect(northOptions({...match,gss_code:'S12000022'},now)).toEqual([]);
  expect(northOptions({...match,latitude:52},now)).toEqual([]);
  expect(northOptions(match,new Date(now.getTime()+7*86400000))).toEqual([]);
});
