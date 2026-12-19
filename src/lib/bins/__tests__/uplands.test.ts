import {afterEach,expect,it,vi} from 'vitest';
import {uplands,uplandsHomes} from '../adapters/uplands';
import {streets} from '../../../../public/uplands-open.json';

afterEach(()=>vi.useRealTimers());
it('restricts Swansea to mapped Uplands homes and weekly food on published dates',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T10:00Z'));
  const homes=Object.keys(streets).flatMap(pc=>uplandsHomes(pc));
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
  expect(uplandsHomes('SA2 0RQ')).toHaveLength(1);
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
  const homes=Object.keys(streets).flatMap(pc=>uplandsHomes(pc));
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
    expect(rows).toHaveLength(24);
  }
  expect(selected.map(h=>h.postcode).sort()).toEqual(['SA2 0AH','SA2 0RQ']);
  vi.setSystemTime(new Date('2026-12-24T00:00Z'));
  for(const home of selected){
    const left=await uplands.getCollections(home);
    expect(left.filter(e=>e.date==='2026-12-31').map(e=>e.colour)).toEqual(['unknown','pink']);
  }
  vi.setSystemTime(new Date('2027-01-01T00:00Z'));
  expect(Object.keys(streets).flatMap(pc=>uplandsHomes(pc))).toEqual(selected);
  for(const home of selected){
    const rows=await uplands.getCollections(home);
    expect(rows.filter(e=>e.dateSource==='estimate')).toHaveLength(6);
    expect(rows.every(e=>e.dateSource===(e.bin_type==='food'?'estimate':'calendar'))).toBe(true);
    expect(rows.filter(e=>e.colour==='black').map(e=>e.date)).toEqual(['2027-01-06','2027-01-20','2027-02-03']);
    expect(rows.filter(e=>e.colour==='pink').map(e=>e.date)).toEqual(['2027-01-13','2027-01-27','2027-02-10']);
  }
  vi.setSystemTime(new Date('2027-02-04T00:00Z'));
  expect((await uplands.getCollections(selected[0])).map(e=>e.colour)).toEqual(['pink','unknown']);
  vi.setSystemTime(new Date('2027-02-11T00:00Z'));
  expect(await uplands.getCollections(selected[0])).toEqual([]);
});

it('exports the six upcoming bag days with the food estimate labelled',async()=>{
  const {buildCalendar}=await import('../accounts/ics');
  vi.useFakeTimers().setSystemTime(new Date('2027-01-01T00:00Z'));
  const [home]=uplandsHomes('SA2 0AH');
  const collections=await uplands.getCollections(home);
  const text=buildCalendar({code:'W06000011',council:'Swansea',uidSeed:'test',
    siteUrl:'https://example.org',collections}).replace(/\r?\n /g,'');
  expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(6);
  expect(text).toContain('Food waste · weekly estimate');
  expect(text).toContain('Pink bag · Plastics');
  expect(text).not.toContain(home.display);
});
