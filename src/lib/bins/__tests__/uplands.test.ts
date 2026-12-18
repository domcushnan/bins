import {afterEach,expect,it,vi} from 'vitest';
import {uplands,uplandsHomes} from '../adapters/uplands';
import {streets} from '../../../../public/uplands-open.json';

afterEach(()=>vi.useRealTimers());
it('restricts Swansea to mapped Uplands homes and weekly food on published dates',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T10:00Z'));
  const homes=Object.keys(streets).flatMap(uplandsHomes);
  expect(new Set(homes.map(h=>h.uprn)).size).toBe(84);
  expect(uplandsHomes('sa20rq')).toHaveLength(21);
  expect(uplandsHomes('SA6 6QH')).toEqual([]);
  expect(await uplands.getCollections({...homes[0],postcode:'SA2 0RQ'})).toEqual([]);
  expect((await uplands.getCollections(homes[0])).map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-23','food'],['2026-12-31','food'],
  ]);
  vi.setSystemTime(new Date('2026-12-24T00:00Z'));
  expect(await uplands.getCollections(homes[0])).toHaveLength(1);
  vi.setSystemTime(new Date('2027-01-01T00:00Z'));
  expect(uplandsHomes('SA2 0RQ')).toEqual([]);
});
