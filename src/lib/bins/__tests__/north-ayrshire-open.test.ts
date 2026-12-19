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

import {standardContainers} from '../containers';
it.each([
  ['21','28','29','04','05'],['22','29','30','05','06'],['23','30','31','06','07'],
])('applies the Arran shift once for the round anchored on December %s',(day,from,to,jan,next)=>{
  const blue='2026-12-'+day;
  for(const [nominal,actual] of [['2026-12-'+from,'2026-12-'+to],['2027-01-'+jan,'2027-01-'+next]]){
    const visits=northDates(['Arran',nominal,blue,null,null],blue);
    expect(visits[1]).toMatchObject({date:actual,colour:'grey',dateSource:'holiday'});
    expect(northDates(['Arran',actual,blue,null,null],blue)[1].date).toBe(actual);
    expect(northDates(['1A',nominal,blue,null,null],blue)[1].date).toBe(nominal);
    expect(standardContainers('S12000021',visits[0])[0].contents).toContain('glass');
    expect(standardContainers('S12000021',visits[1])[0].colour).toBe('grey');
  }
});

it('retains exact rural postcode locations and distinguishes the island from the mainland',()=>{
  const match={latitude:55.644971,longitude:-5.381847,gss_code:'S12000021',postcode:'KA27 8HP',council_name:'North Ayrshire'};
  const island=northOptions(match,new Date(asOf));
  expect(island.filter(o=>o.address.point.postcodeMatch)).toHaveLength(71);
  expect(island.some(o=>o.distance>4300 && o.address.point.distant && o.address.point.postcodeMatch)).toBe(true);
  expect(island.every(o=>o.distance<=1200 || o.address.point.postcodeMatch)).toBe(true);
  const mainland=northOptions({...match,latitude:55.650349,longitude:-4.789683,postcode:'KA21 6GA'},new Date(asOf));
  const labelled=mainland.filter(o=>o.address.display.endsWith(', KA21 6GA'));
  expect(labelled).toHaveLength(67);
  expect(labelled.every(o=>o.address.point.postcodeMatch && !o.arran)).toBe(true);
  expect(new Set(mainland.map(o=>o.address.uprn)).size).toBe(mainland.length);
  const blue=labelled[0].collections.find(c=>c.colour==='blue')!;
  expect(standardContainers('S12000021',blue)[0].contents).toBe('Paper and cardboard');
});
