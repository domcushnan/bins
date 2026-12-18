import { expect, it } from 'vitest';
import { plymouthDates } from '../adapters/plymouth';
import { jointService } from '../shared-service';

it('keeps only published dates with the correct weekday and service', () => {
  const visits = plymouthDates([
    "Today's date: 18/12/2026", 'Brown domestic bin', 'Monday, 28/12/2026',
    'Green recycling bin', 'Monday, 21/12/2026', 'Monday, 21/12/2026',
    'Food waste bin', 'Monday, 21/12/2026', 'Tuesday, 28/12/2026',
    'Monday, 14/12/2026','Property not registered for garden waste collections','Monday, 04/01/2027',
  ], new Date('2026-12-18'));
  expect(visits.map(c=>[c.date,c.bin_type,c.colour])).toEqual([
    ['2026-12-21','recycling','green'],['2026-12-21','food','unknown'],['2026-12-28','general','brown'],
  ]);
  expect(visits.every(c=>c.dateSource==='council' && c.frequency==='unknown')).toBe(true);
});

it('only replaces the Plymouth placeholder with no history', () => {
  const code = 'E06000026';
  const row = {gss_code:code,active:false,adapter_type:'planned',scrape_status:'planned',
    last_success:null,last_scraped:null,base_url:'https://plymouth-self.achieveservice.com',
    notes:'Main site Cloudflare-challenged; Achieve form definition not reachable, so no postcode address lookup yet.'};
  expect(jointService(code,row)).toBe(true);
  expect(jointService(code,{...row,notes:'paused'})).toBe(false);
  expect(jointService(code,{...row,last_scraped:'2026-12-17'})).toBe(false);
});
