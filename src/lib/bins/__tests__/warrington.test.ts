import { expect, it } from 'vitest';
import { warringtonDates } from '../adapters/warrington';
import { jointService } from '../shared-service';

it('combines cards and out-of-order dated rows without repeating December', () => {
  const rows = warringtonDates(`Black bin
23 Dec
Report a problem
Blue bin
31 Dec
Green bin
Not subscribed
Food waste bin
23 Dec
Future collections
7 Jan
Black and food waste bins
8 Apr
Blue and food waste bins
23 Dec
Black and food waste bins
31 Dec
Blue and food waste bins
Download a waste collection calendar
15 Apr
Green bin`, new Date('2026-12-18'));
  expect(rows.map(c => [c.date,c.bin_type])).toEqual([
    ['2026-12-23','general'],['2026-12-23','food'],
    ['2026-12-31','recycling'],['2026-12-31','food'],
    ['2027-01-07','general'],['2027-01-07','food'],
    ['2027-04-08','recycling'],['2027-04-08','food'],
  ]);
});

it('rejects stale, distant and invalid days and respects explicit garden dates', () => {
  const rows = warringtonDates('Future collections\n1 Dec\nBlue bin\n31 Feb\nBlack bin\n28 Jun\nBlue bin\n1 Jan\nGreen bin',new Date('2026-12-18'));
  expect(rows).toEqual([{date:'2027-01-01',bin_type:'garden',colour:'green',dateSource:'council',frequency:'unknown'}]);
});

it('keeps the hosted lookup disabled after a production failure', () => {
  const code = 'E06000007';
  const row = {gss_code:code,active:false,adapter_type:'planned',scrape_status:'error',
    last_success:null,last_scraped:null,base_url:'https://www.warrington.gov.uk',
    notes:'Bin lookup page serves a Cloudflare challenge to cloud requests; no workaround.'};
  expect(jointService(code,row)).toBe(false);
  expect(jointService(code,{...row,notes:'paused'})).toBe(false);
  expect(jointService(code,{...row,last_scraped:'2026-12-17'})).toBe(false);
});
