import { expect, it } from 'vitest';
import { inverclydeDates } from '../adapters/inverclyde';
import { jointService } from '../shared-service';

const now=new Date('2026-12-18');
it('uses both visits in the waste panel and ignores the seasonal notice',()=>{
  const rows=inverclydeDates(`Garden waste service Monday 16 March 2026.
Your next collection will be your Recycling Bin on...
Tuesday 22nd December 2026
The following week we will collect your General Waste and Food Bins on...
Tuesday 29th December 2026`,now);
  expect(rows.map(e=>[e.date,e.bin_type])).toEqual([
    ['2026-12-22','recycling'],['2026-12-29','general'],['2026-12-29','food'],
  ]);
});
it('uses the published Sunday changes, rejecting a mismatched weekday',()=>{
  const visits=inverclydeDates(`Your next collection will be your Recycling Bin on... Friday 25th December 2026
The following week we will collect your General Waste and Food Bins on... Friday 1st January 2027
Your next collection will be your Recycling Bin on... Monday 2nd January 2027`,now);
  expect(visits.map(e=>e.date)).toEqual(['2026-12-27','2027-01-03','2027-01-03']);
  expect(visits.every(e=>e.dateSource==='holiday')).toBe(true);
});
it('requires the original planned GIS placeholder',()=>{
  const code='S12000018';
  const row={gss_code:code,active:false,adapter_type:'playwright',scrape_status:'planned',last_success:null,
    last_scraped:'2026-05-24T19:39:31.674+00:00',notes:'Custom GIS mapping platform — Playwright likely needed'};
  expect(jointService(code,row)).toBe(true);
  expect(jointService(code,{...row,notes:'paused'})).toBe(false);
});
