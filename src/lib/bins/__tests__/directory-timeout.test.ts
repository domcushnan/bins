import {expect,it,vi} from 'vitest';
import {rememberDirectory,directoryDeadline,matchedSchedule,offeredRows,timedOut} from '../directory-timeout';
import type {BinAdapter} from '../adapters/base';

const code='S12000034';
const row={display:'Test home',uprn:'123',postcode:'AB1 2CD'};

it('only allows a timed out directory read for recently checked active councils',()=>{
  const now=Date.parse('2026-12-19T03:00Z');
  expect(directoryDeadline(code,now)).toBeDefined();
  expect(directoryDeadline('E08000009',now)).toBeDefined();
  expect(directoryDeadline('E07000099',now)).toBeUndefined();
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

it('renews a live read after snapshot expiry but drops disabled, missing and refused entries',()=>{
  const later=Date.parse('2027-01-04T10:00Z');
  const live={status:200,data:{active:true,gss_code:code,adapter_type:'custom',scrape_status:'live'},error:null};
  expect(directoryDeadline(code,later)).toBeUndefined();
  for(const change of [{data:null},{data:{...live.data,active:false}},{status:403},{data:{...live.data,gss_code:'X'}}]){
    rememberDirectory(code,live,later);
    expect(directoryDeadline(code,later+100)).toBeDefined();
    rememberDirectory(code,{status:0,data:null,error:{}},later+100);
    expect(directoryDeadline(code,later+7*86400000)).toBeUndefined();
    rememberDirectory(code,{...live,...change},later+150);
    expect(directoryDeadline(code,later+200)).toBeUndefined();
  }
});

it.each([
  ['E06000022','bartec'],['S12000039','playwright'],['N09000009','playwright'],
  ['W06000002','planned'],['E09000016','whitespace'],['E09000024','ical'],
])('only renews the checked live directory type for %s',(gss_code,adapter_type)=>{
  const now=Date.parse('2026-12-19T05:00Z');
  const data={active:true,gss_code,adapter_type,scrape_status:'live'};
  expect(directoryDeadline(gss_code,now)).toBeDefined();
  for(const change of [{adapter_type:'custom'},{active:false},{scrape_status:'planned'}]){
    rememberDirectory(gss_code,{status:200,data:{...data,...change},error:null},now);
    expect(directoryDeadline(gss_code,now+100)).toBeUndefined();
    rememberDirectory(gss_code,{status:200,data,error:null},now+200);
    expect(directoryDeadline(gss_code,now+300)).toBeDefined();
  }
});

it('coalesces matching single-session selections, but rechecks changed labels and IDs',async()=>{
  const adapter:BinAdapter={
    lookupAddresses:vi.fn(),getCollections:vi.fn(),
    lookupOffered:vi.fn(async choice=>choice.display===row.display && choice.uprn===row.uprn
      ? [{date:'2027-01-01',colour:'unknown',frequency:'unknown' as const,bin_type:'food' as const}]:null),
  };
  const get=(choice=row)=>matchedSchedule(adapter,'E09000031','Test',choice,false);
  const [first,second]=await Promise.all([get(),get()]);
  expect(first?.collections).toHaveLength(1);
  expect(second).toBe(first);
  expect(adapter.lookupOffered).toHaveBeenCalledOnce();
  expect(await get({...row,display:'Changed'})).toBeNull();
  expect(await get({...row,uprn:'999'})).toBeNull();
  expect(adapter.lookupOffered).toHaveBeenCalledTimes(3);
  expect(adapter.lookupAddresses).not.toHaveBeenCalled();
  expect(adapter.getCollections).not.toHaveBeenCalled();
});
