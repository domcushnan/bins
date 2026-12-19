import {expect,it,vi} from 'vitest';
import {directoryDeadline,matchedSchedule,offeredRows,timedOut} from '../directory-timeout';
import type {BinAdapter} from '../adapters/base';

const code='S12000034';
const row={display:'Test home',uprn:'123',postcode:'AB1 2CD'};

it('only allows a timed out directory read for recently checked active councils',()=>{
  const now=Date.parse('2026-12-19T03:00Z');
  expect(directoryDeadline(code,now)).toBeDefined();
  expect(directoryDeadline('E08000009',now)).toBeDefined();
  expect(directoryDeadline('E08000008',now)).toBeUndefined();
  expect(directoryDeadline(code,now+7*86400000)).toBeUndefined();
  const failed={status:0,data:null,error:{}};
  expect(timedOut(undefined,failed)).toBe(false);
  expect(timedOut(directoryDeadline(code,now),failed)).toBe(false);
  expect(timedOut(AbortSignal.abort(),failed)).toBe(true);
  for(const status of [200,401,403,404,429,500])expect(timedOut(AbortSignal.abort(),{...failed,status})).toBe(false);
  expect(timedOut(AbortSignal.abort(),{...failed,data:{active:false}})).toBe(false);
});

it('matches offered choices before loading a schedule and shares concurrent work',async()=>{
  const adapter:BinAdapter={
    lookupAddresses:vi.fn(async()=>[row]),
    getCollections:vi.fn(async()=>[{date:'2027-01-01',colour:'unknown',frequency:'weekly' as const,bin_type:'food' as const}]),
  };
  await offeredRows(adapter,code,row.postcode);
  for(const changed of [{uprn:'234'},{display:'Other'},{postcode:'AB2 3CD'}]){
    expect(await matchedSchedule(adapter,code,'Test',{...row,...changed},false)).toBeNull();
  }
  expect(adapter.getCollections).not.toHaveBeenCalled();
  const results=await Promise.all([1,2].map(()=>matchedSchedule(adapter,code,'Test',row,false)));
  expect(results[0]?.collections).toHaveLength(1);
  expect(results[0]).toBe(results[1]);
  expect(adapter.getCollections).toHaveBeenCalledTimes(1);
  expect(adapter.lookupAddresses).toHaveBeenCalledTimes(2);
});
