import { expect, it } from 'vitest';
import { eastCambsDates } from '../adapters/east-cambridgeshire';
import { jointService } from '../shared-service';
import { collectionLabel } from '../collection-label';

const code = 'E07000009';
it('keeps different containers on the same day and only dates in the calendar', () => {
  const dates = eastCambsDates([
    'PURPLE BAGS X3 - 18/12/2026', 'OUTDOOR FOOD CADDY - 18/12/2026',
    'CLEAR BAGS - 29/12/2026', 'CLEAR BAGS - 29/12/2026', 'BROWN BAGS - 29/01/2027',
    'CLEAR BAGS - 31/02/2027', 'CLEAR BAGS - 17/12/2026', 'BROWN BAGS - monthly',
  ], new Date('2026-12-18'));
  expect(dates.map(d => [d.date,d.bin_type,collectionLabel(code,d)])).toEqual([
    ['2026-12-18','general','Purple bags (general waste)'], ['2026-12-18','food','Food waste caddy'],
    ['2026-12-29','recycling','Clear bags (recycling)'], ['2027-01-29','garden','Brown bags (garden waste)'],
  ]);
  expect(dates.every(d => d.dateSource === 'council' && d.frequency === 'unknown')).toBe(true);
});
it('uses the new calendar only for the unmodified legacy website placeholder', () => {
  const row = {gss_code:code, active:false, adapter_type:'planned', scrape_status:'error',
    last_success:null, last_scraped:null, base_url:'https://www.eastcambs.gov.uk',
    notes:'Council site answers 403 to plain requests; no adapter.'};
  expect(jointService(code,row)).toBe(true);
  expect(jointService(code,{...row,notes:'paused'})).toBe(false);
  expect(jointService(code,{...row,last_scraped:'2026-12-17'})).toBe(false);
  expect(jointService(code,{...row,base_url:'https://eastcambs-self.achieveservice.com'})).toBe(false);
});
