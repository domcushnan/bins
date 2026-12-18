import { expect, it } from 'vitest';
import { newryDates } from '../adapters/newry-mourne-down';
import { jointService } from '../shared-service';
import { collectionLabel } from '../collection-label';

const code = 'N09000010';
const path = '/bin-collections/THU-Z1.pdf';
const digest = '28e82b15cd420b66171ca3ee9851f630550a904c9949666afaec34823a79758a';
const now = new Date('2026-12-18');
it('does not transfer a route to a different calendar, edition or year', () => {
  expect(newryDates('/different.pdf',digest,now)).toEqual([]);
  expect(newryDates(path,'changed',now)).toEqual([]);
  expect(newryDates(path,digest,new Date('2027-04-23'))).toEqual([]);
});
it('preserves the normal Christmas Eve service and combined food and garden bin', () => {
  const dates = newryDates(path,digest,now);
  expect(dates).toHaveLength(27);
  expect(dates.slice(0,3).map(c=>[c.date,collectionLabel(code,c)])).toEqual([
    ['2026-12-24','General waste'],['2026-12-24','Brown bin (food and garden waste)'],['2026-12-31','Recycling'],
  ]);
  expect(dates.every(c=>c.dateSource==='calendar' && new Date(c.date).getUTCDay()===4)).toBe(true);
});
it('does not replace an edited or subsequently probed entry', () => {
  const row={gss_code:code,active:false,adapter_type:'custom',scrape_status:'planned',
    last_success:null,last_scraped:'2026-05-24T19:39:54.64+00:00',
    notes:'BLOCKED: JS-rendered postcode form only, no PDF or API — requires reverse-engineering form endpoint'};
  expect(jointService(code,row)).toBe(true);
  expect(jointService(code,{...row,notes:'paused'})).toBe(false);
  expect(jointService(code,{...row,last_scraped:'2026-12-17'})).toBe(false);
});
