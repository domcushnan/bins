import {expect,it} from 'vitest';
import {harboroughVisits} from '../adapters/harborough';
import {allowsMap} from '../map-areas';
import {jointService} from '../shared-service';

it('accepts only the reviewed Harborough placeholder',()=>{
  const code='E07000131';
  const plan={active:false,adapter_type:'planned',gss_code:code,scrape_status:'error',
    last_success:null,last_scraped:null,notes:'Lookup host filters by user agent; no adapter.'};
  expect(jointService(code,plan)).toBe(false);
  expect(allowsMap(code,plan)).toBe(true);
  expect(allowsMap(code,{...plan,notes:'Paused'})).toBe(false);
  expect(jointService(code,{...plan,notes:'Paused'})).toBe(false);
});
it('keeps next services in order and excludes undated subscriptions and past visits',()=>{
  const now=new Date('2026-12-18T12:00Z');
  const rows=harboroughVisits(['Black bin 30 December 2026','Blue-lidded bin 23 December 2026',
    'Green bin unavailable','Black bin 16 December 2026'],now);
  expect(rows.map(e=>[e.date,e.bin_type])).toEqual([['2026-12-23','recycling'],['2026-12-30','general']]);
  expect(harboroughVisits(['Unknown collection 30 December 2026'],now)).toEqual([]);
});
