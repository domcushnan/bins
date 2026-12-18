import {afterEach,expect,it,vi} from 'vitest';
import {eastRidingAdapter} from '../adapters/east-riding';
import {exeterAdapter} from '../adapters/exeter';
import {leedsAdapter} from '../adapters/leeds';
import {collectionLabel} from '../collection-label';

const address={uprn:'902',display:'Example',postcode:'ZZ1 1ZZ'};
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();});

it('never substitutes the first East Riding address when the selection no longer matches',async()=>{
  vi.stubEnv('EAST_RIDING_API_KEY','fixture');
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18'));
  const other={UPRN:'901',PostCode:'ZZ1 1ZZ',BlueDate:'2026-12-21'};
  const selected={UPRN:902,PostCode:'ZZ11ZZ',BrownDate:'2026-12-29',GreenDate:'2027-02-30'};
  const reply=(dataReturned:unknown[])=>vi.stubGlobal('fetch',async()=>Response.json({dataReturned}));
  reply([other]);
  expect(await eastRidingAdapter.getCollections(address)).toEqual([]);
  reply([{...selected,PostCode:'ZZ1 2ZZ'}]);
  expect(await eastRidingAdapter.getCollections(address)).toEqual([]);
  reply([selected,selected]);
  expect(await eastRidingAdapter.getCollections(address)).toEqual([]);
  reply([other,selected]);
  const result=await eastRidingAdapter.getCollections(address);
  expect(result.map(c=>[c.date,collectionLabel('E06000011',c)])).toEqual([['2026-12-29','Food and garden waste']]);
});

it('drops Exeter responses for another UPRN',async()=>{
  vi.stubGlobal('fetch',async()=>Response.json([{UPRN:'901',Results:'<h2>Refuse collection</h2><h3>Thursday, 31st December 2026</h3>'}]));
  expect(await exeterAdapter.getCollections(address)).toEqual([]);
});

it('keeps council dates throughout the 24-week Leeds lookup window',async()=>{
  vi.stubEnv('LEEDS_API_SUBSCRIPTION_KEY','fixture');
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T12:00:00Z'));
  const mock=vi.fn(async(_url:string)=>Response.json([
    {date:'2026-12-17',type:'Black'},{date:'2027-02-30',type:'Green'},
    {date:'2027-03-31',type:'Brown'},{date:'2027-06-05',type:'Green'},
  ]));
  vi.stubGlobal('fetch',mock);
  const rows=await leedsAdapter.getCollections(address);
  expect(new URL(mock.mock.calls[0][0]).searchParams.get('endDate')).toBe('2027-06-04');
  expect(rows.map(c=>[c.date,c.bin_type,c.frequency])).toEqual([['2027-03-31','garden','unknown']]);
});
