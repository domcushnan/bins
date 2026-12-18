import {it,expect,vi,afterEach} from 'vitest';
import {gardenOptions,rbkcGarden} from '../adapters/rbkc-garden';
import {residentAdapter} from '../adapters/alternating-rounds';
const now=new Date('2026-12-18T12:00Z');
const code='E09000020';
afterEach(()=>vi.useRealTimers());
it.each([
  ['SW3 4NG','South',41,['12-23','01-06','01-20','02-03','02-17','03-03','03-17','03-31']],
  ['W8 7SH','North',26,['12-30','01-13','01-27','02-10','02-24','03-10','03-24']],
] as const)('matches only the published subscriber calendar at %s',async(pc,area,count,days)=>{
  vi.useFakeTimers().setSystemTime(now);
  const rows=gardenOptions(pc,now);
  const homes=rows.filter(r=>r.address.uprn.startsWith('kc27-home-'));
  expect(homes).toHaveLength(count);
  expect(new Set(homes.map(x=>x.address.uprn)).size).toBe(count);
  const printed=rows.find(r=>r.address.uprn==='kc27-area-'+area)!;
  expect(printed.collections.map(c=>c.date.slice(5))).toEqual(days);
  expect(printed.collections.every(c=>c.dateSource==='calendar' && c.bin_type==='garden' && new Date(c.date).getUTCDay()===3)).toBe(true);
  expect(homes.every(h=>h.collections===printed.collections && h.address.display.endsWith(', '+pc))).toBe(true);
  expect(await rbkcGarden.getCollections({...homes[0].address,postcode:'W8 7LN'})).toEqual([]);
});
it('only offers manual calendar areas without street evidence and expires each separately',()=>{
  expect(gardenOptions('W8 7LN',now).map(r=>r.address.display)).toEqual(['North garden calendar','South garden calendar']);
  expect(gardenOptions('W8 7SH',new Date('2027-03-25T12:00Z')).map(r=>r.address.display)).toEqual(['South garden calendar']);
  expect(gardenOptions('SW3 4NG',new Date('2027-04-01T12:00Z'))).toEqual([]);
  expect(residentAdapter(code,{gss_code:code,active:false},'W8 7SH')).toBeNull();
});
