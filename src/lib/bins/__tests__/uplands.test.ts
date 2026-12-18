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

import {uplandsBags} from '../uplands-bags';

it('only adds bag visits for the chosen week and original listed dates',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T10:00Z'));
  const food=await uplands.getCollections(uplandsHomes('SA2 0RQ')[0]);
  expect(uplandsBags(food)).toEqual([]);
  expect(uplandsBags(food,'green').map(c=>[c.date,c.colour])).toEqual([
    ['2026-12-23','black'],['2026-12-23','green'],['2026-12-23','green'],['2026-12-31','pink']]);
  expect(uplandsBags(food.slice(1),'pink').map(c=>c.colour)).toEqual(['black','green','green']);
  expect(uplandsBags([{...food[0],date:'2027-01-06'}],'green')).toEqual([]);
  expect(food).toHaveLength(2);
});

it('uses the dated bag rotation only for the two matched open homes',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T10:00Z'));
  const homes=Object.keys(streets).flatMap(uplandsHomes);
  const selected=[];
  for(const home of homes){
    const rows=await uplands.getCollections(home);
    if(rows.length===2){
      expect(rows.every(e=>e.bin_type==='food')).toBe(true);
      continue;
    }
    selected.push(home);
    expect(rows.filter(e=>e.date==='2026-12-23').map(e=>e.colour)).toEqual(['unknown','black','green','green']);
    expect(rows.filter(e=>e.date==='2026-12-31').map(e=>e.colour)).toEqual(['unknown','pink']);
    expect(rows).toHaveLength(6);
  }
  expect(selected.map(h=>h.postcode).sort()).toEqual(['SA2 0AH','SA2 0RQ']);
  vi.setSystemTime(new Date('2026-12-24T00:00Z'));
  for(const home of selected){
    const left=await uplands.getCollections(home);
    expect(left.map(e=>e.colour)).toEqual(['unknown','pink']);
  }
  vi.setSystemTime(new Date('2027-01-01T00:00Z'));
  expect(await uplands.getCollections(selected[0])).toEqual([]);
});
