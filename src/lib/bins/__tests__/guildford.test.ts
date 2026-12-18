import {expect,it} from 'vitest';
import {guildfordDates} from '../adapters/guildford';
import {jointService} from '../shared-service';

it('reads only the next column and validates weekdays across New Year',()=>{
  const headings=['Bin Type','Previous Collection','Next Collection'];
  const rows=[
    ['Food Containers\nFood Waste 23L x 1','Wednesday, 16 December','Wednesday, 23 December'],
    ['Recycling Containers','Wednesday, 9 December','Wednesday, 23 December'],
    ['Refuse Containers','Wednesday, 16 December','Thursday, 31 December'],
    ['Garden Waste Containers','Wednesday, 16 December','Wednesday, 13 January'],
    ['Unknown','','Wednesday, 13 January'],
    ['Refuse Containers','','Friday, 13 January'],
    ['Refuse Containers','','Wednesday, 16 December'],
    ['Food Containers','','Friday, 25 December 2020'],
  ];
  const now=new Date('2026-12-18');
  expect(guildfordDates([headings,...rows,rows[0]],now).map(r=>[r.date,r.bin_type,r.dateSource])).toEqual([
    ['2026-12-23','food','council'],['2026-12-23','recycling','council'],
    ['2026-12-31','general','council'],['2027-01-13','garden','council'],
  ]);
  expect(guildfordDates([headings.reverse(),...rows],now)).toEqual([]);
});

it('only replaces the untouched Guildford placeholder',()=>{
  const code='E07000209';
  const plan={gss_code:code,active:false,adapter_type:'planned',scrape_status:'planned',last_success:null,
    base_url:'https://my.guildford.gov.uk',
    notes:'Lookup is a Salesforce Experience Cloud component that needs a browser; no adapter yet.'};
  expect(jointService(code,plan)).toBe(true);
  expect(jointService(code,{...plan,notes:'Disabled'})).toBe(false);
  expect(jointService(code,{...plan,last_success:'2026-12-01'})).toBe(false);
});
