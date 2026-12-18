import {expect, it} from 'vitest';
import {southValeDates} from '../adapters/south-vale';
import {torridgeDates} from '../adapters/torridge';
import {jointService} from '../shared-service';

const now = new Date('2026-12-18T15:00:00Z');

it('takes the printed day from each week, excluding past dates and unrelated booking text', () => {
  const panels = [
    'This week — Refuse Thursday, 17th December 2026 Food waste',
    'Next week — Recycling Thursday, 24th December Thursday, 24th December 2026 Garden Waste subscribers Food waste Bulky waste',
  ];
  const rows = southValeDates(panels, now);
  expect(rows.map(x => x.bin_type)).toEqual(['recycling','food','garden']);
  expect(rows.every(x => x.date === '2026-12-24')).toBe(true);
  expect(southValeDates(['Next week — Refuse Wednesday, 23rd December 2026 Food waste'],now)
    .map(x=>x.bin_type)).toEqual(['general','food']);
});

it('omits garden service during the published break and never fabricates next week', () => {
  expect(southValeDates(['This week — Recycling Tuesday, 29th December 2026 Garden Waste subscribers'],now)
    .map(x=>x.bin_type)).toEqual(['recycling']);
  expect(southValeDates(['This week — Refuse Next week → Thursday'],now)).toEqual([]);
  expect(torridgeDates('Garden Waste: Monday 4th January',now)).toEqual([]);
});

it('handles yearless Torridge dates and ignores undated recurrence rules', () => {
  expect(torridgeDates(`
    Refuse: Thursday 24th December then every alternate Thursday
    Recycling: Monday 21st December then every Monday
    Garden Waste: Wednesday 27th January then every alternate Wednesday
  `,now).map(x=>[x.date,x.bin_type])).toEqual([
    ['2026-12-21','recycling'],['2026-12-24','general'],['2027-01-27','garden'],
  ]);
});

it.each(['E07000046','E07000179','E07000180'])('retains explicit disables for %s',code=>{
  expect(jointService(code,null)).toBe(true);
  expect(jointService(code,{active:false})).toBe(false);
});

it.each([['E07000179','southoxon'], ['E07000180','whitehorsedc']])('recognises the untouched legacy planning row for %s', (code, name) => {
  const seed = {
    gss_code: code, active:false, adapter_type:'planned', scrape_status:'planned', last_success:null,
    base_url:'https://eform.'+name+'.gov.uk',
    notes:'Ebase form behind a gateway that filters by user agent; not built.',
  };
  expect(jointService(code,seed)).toBe(true);
  expect(jointService(code,{...seed,notes:'Disabled'})).toBe(false);
  expect(jointService(code,{...seed,last_success:'2026-12-12'})).toBe(false);
  expect(jointService(code,{...seed,base_url:'https://example.com'})).toBe(false);
  expect(jointService(code,{...seed,adapter_type:'custom'})).toBe(false);
});
