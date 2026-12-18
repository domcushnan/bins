import { expect, it } from 'vitest';
import { clacksDates } from '../adapters/clackmannanshire';
import { collectionLabel } from '../collection-label';
import { jointService } from '../shared-service';

const code = 'S12000005';
it('preserves distinct recycling labels and the published Monday following New Year', () => {
  const events = clacksDates([
    'Tuesday 22 December 2026: Food caddy',
    'Tuesday 29 December 2026: Food caddy, Grey bin',
    'Monday 4 January 2027: Green bin',
    'Tuesday 12 January 2027: Blue bin, Food caddy',
    'Tuesday 12 January 2027: Blue bin',
    'Tuesday 16 March 2027: Brown bin',
  ],new Date('2026-12-23'));
  expect(events.map(c=>[c.date,c.bin_type,collectionLabel(code,c)])).toEqual([
    ['2026-12-29','food','Food caddy'], ['2026-12-29','recycling','Grey bin (paper and card)'],
    ['2027-01-04','general','Green bin (general waste)'],
    ['2027-01-12','recycling','Blue bin (cans and plastics)'], ['2027-01-12','food','Food caddy'],
    ['2027-03-16','garden','Brown bin (garden waste)'],
  ]);
  expect(events.every(c=>c.dateSource==='calendar')).toBe(true);
});
it('ignores mismatched weekdays, unknown services and navigation items', () => {
  expect(clacksDates(['Tuesday 4 January 2027: Green bin','Tuesday 5 January 2027: Unknown','Find my bins'],
    new Date('2026-12-18'))).toEqual([]);
});
it('respects changed configuration or a subsequent check', () => {
  const row = {gss_code:code,active:false,adapter_type:'playwright',scrape_status:'planned',
    last_success:null,last_scraped:'2026-05-24T19:39:29.254+00:00',
    notes:'JS-rendered form, platform unknown — headless browser likely needed'};
  expect(jointService(code,row)).toBe(true);
  expect(jointService(code,{...row,notes:'paused'})).toBe(false);
  expect(jointService(code,{...row,last_scraped:'2026-12-17'})).toBe(false);
  expect(jointService(code,{...row,last_success:'2026-12-17'})).toBe(false);
});
