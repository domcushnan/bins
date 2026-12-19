import {expect,it,vi} from 'vitest';
import {rememberDirectory,directoryDeadline,matchedSchedule,offeredRows,timedOut,timeoutSource} from '../directory-timeout';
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

it('limits shared fallback to reviewed sources and honours changes during a timeout',()=>{
  const now=Date.parse('2026-12-19T06:00Z');
  const lookup=(id:string,time=now)=>timeoutSource(id,AbortSignal.abort(),{status:0,error:{},data:null},time);
  expect(lookup('E07000108')).toBe('shared');
  expect(lookup('E06000045')).toBe('shared');
  expect(lookup('E07000037')).toBe('direct');
  for(const id of ['E07000176','E07000093','E07000064'])expect(lookup(id)).toBeUndefined();
  expect(lookup('E07000108',now+7*86400000)).toBeUndefined();
  rememberDirectory('E07000108',{status:200,error:null,data:{active:false}},now);
  expect(lookup('E07000108')).toBeUndefined();
  rememberDirectory('E07000108',{status:200,error:null,data:null},now);
  expect(lookup('E07000108')).toBe('shared');
});

it('recognises the retired Sunderland record across health refreshes and respects refusals',()=>{
  const now=Date.parse('2026-12-19T06:00Z');
  const id='E08000024';
  const lookup=()=>timeoutSource(id,AbortSignal.abort(),{status:0,error:{},data:null},now);
  const data={gss_code:id,active:false,adapter_type:'custom',scrape_status:'live',
    last_success:'2026-12-19T03:33:04.902Z',last_scraped:'2026-12-19T03:33:04.902Z',
    notes:'Blocked (Dec 2026): the bin-day lookup moved to www.sunderland.gov.uk/bindays, which sits behind a Cloudflare bot challenge for automated clients. Not bypassed by design. Previous: ASP.NET WebForms scrape with ViewState. | 18 Dec 2026: switched off because the probe postcode and a random postcode both return no addresses from Vercel (cloud-blocked or council-side), which showed users a misleading "No addresses found".'};
  expect(lookup()).toBe('dashboard');
  for(const change of [{notes:'disabled'},{adapter_type:'planned'},{gss_code:'other'}]){
    rememberDirectory(id,{status:200,error:null,data:{...data,...change}},now);
    expect(lookup()).toBeUndefined();
    rememberDirectory(id,{status:200,error:null,data},now);
    expect(lookup()).toBe('dashboard');
  }
  rememberDirectory(id,{status:403,error:{},data:null},now);
  expect(lookup()).toBeUndefined();
});

it('withdraws the Caerphilly timeout path on recovery, disable, wrong adapter or expiry',()=>{
  const id='W06000018',now=Date.parse('2026-12-19T06:30Z');
  const data={gss_code:id,active:true,adapter_type:'custom',scrape_status:'error',notes:null};
  const eligible=()=>directoryDeadline(id,now,true);
  expect(directoryDeadline(id,now)).toBeUndefined();
  expect(eligible()).toBeDefined();
  expect(directoryDeadline(id,now+7*86400000,true)).toBeUndefined();
  for(const change of [{scrape_status:'live'},{active:false},{adapter_type:'planned'},{notes:'Stop'}]){
    rememberDirectory(id,{status:200,data:{...data,...change},error:null},now);
    expect(eligible()).toBeUndefined();
    rememberDirectory(id,{status:200,data,error:null},now);
    expect(eligible()).toBeDefined();
  }
});

it('preserves but never renews eligibility on a directory schema outage or statement timeout',()=>{
  const now=Date.parse('2026-12-19T06:30Z');
  const id='E08000025';
  const signal=new AbortController().signal;
  const outage={status:503,data:null,error:{code:'PGRST002'}};
  const timeout={status:500,data:null,error:{code:'57014',message:'canceling statement due to statement timeout'}};
  for(const failure of [timeout,outage]){
    rememberDirectory(id,failure,now);
    expect(timeoutSource(id,signal,failure,now)).toBe('map');
    expect(timeoutSource(id,undefined,failure,now)).toBeUndefined();
    expect(timeoutSource(id,signal,failure,Date.parse('2026-12-26T06:00Z'))).toBeUndefined();
    for(const status of [401,403,404,429])expect(timeoutSource(id,signal,{...failure,status},now)).toBeUndefined();
  }
  expect(timeoutSource(id,signal,{...outage,error:{code:'PGRST301'}},now)).toBeUndefined();
  expect(timeoutSource(id,signal,{...timeout,error:{code:'57014',message:'cancelled by admin'}},now)).toBeUndefined();
  expect(timeoutSource(id,signal,{...outage,data:{active:false}},now)).toBeUndefined();
  rememberDirectory(id,{status:200,data:{active:false},error:null},now);
  rememberDirectory(id,outage,now);
  expect(timeoutSource(id,signal,outage,now)).toBeUndefined();
});

it('keeps Norwich on its separate map during short directory outages and honours changes',()=>{
  const now=Date.parse('2026-12-19T06:30Z');
  const gss='E07000148';
  const fail={status:0,error:{},data:null};
  const signal=AbortSignal.abort();
  expect(directoryDeadline(gss,now)).toBeDefined();
  expect(timeoutSource(gss,signal,fail,now)).toBe('norwich');
  expect(timeoutSource(gss,signal,{...fail,status:403},now)).toBeUndefined();
  expect(timeoutSource(gss,signal,fail,now+7*86400000)).toBeUndefined();
  rememberDirectory(gss,{status:200,error:null,data:{gss_code:gss,active:false,notes:'Paused'}},now);
  expect(timeoutSource(gss,signal,fail,now)).toBeUndefined();
  expect(directoryDeadline(gss,now)).toBeUndefined();
});
