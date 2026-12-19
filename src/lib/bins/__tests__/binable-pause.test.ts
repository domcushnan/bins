import {afterEach,expect,it,vi} from 'vitest';
import {fetchBinable} from '../client';

vi.mock('../postcodes',()=>({lookupPostcode:vi.fn(async()=>({status:'found',match:{gss_code:'E06000018'}}))}));
const input={code:'E06000018',postcode:'NG7 1NW',street:'Example Street',houseNumber:'8',consent:true};
const now=Date.parse('2026-12-19T10:00:00Z');
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

it('respects a pause after navigation to a cold instance while retaining matching server calendars',async()=>{
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const storage=new Map<string,string>();
  vi.stubGlobal('sessionStorage',{getItem:(key:string)=>storage.get(key),setItem:(key:string,v:string)=>storage.set(key,v)});
  const fetcher=vi.fn(async()=>Response.json({
    provider:{name:'ReCollect (Example)'},address:{zip:'NG71NW',street:input.street,houseNumber:'8',country:'GB',city:'Nottingham'},
    collections:{residualWaste:{dates:['2026-12-24']}},
  }));
  vi.stubGlobal('fetch',fetcher);
  const {POST:warm}=await import('@/app/api/bins/binable/route');
  const via=(handler:typeof warm)=>(path:string,init?:RequestInit)=>handler(new Request('https://example.org'+path,init));
  expect((await fetchBinable(input,via(warm))).status).toBe(200);
  fetcher.mockResolvedValueOnce(new Response(null,{status:429,headers:{'Retry-After':'266'}}));
  expect((await fetchBinable({...input,houseNumber:'9'},via(warm))).status).toBe(429);
  expect([...storage.values()]).toEqual([String(now+266000)]);
  expect((await fetchBinable(input,via(warm))).status).toBe(200);
  vi.resetModules();
  const {POST:cold}=await import('@/app/api/bins/binable/route');
  const {fetchBinable:reopened}=await import('../client');
  vi.setSystemTime(now+250000);
  const paused=await reopened(input,via(cold));
  expect(paused.status).toBe(429);
  expect(paused.headers.get('Retry-After')).toBe('16');
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect((await reopened({...input,consent:false},via(cold))).status).toBe(400);
  vi.setSystemTime(now+266000);
  expect((await reopened(input,via(cold))).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('keeps the longer pause in memory when browser storage is disabled',async()=>{
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal('sessionStorage',{getItem(){throw Error()},setItem(){throw Error()}});
  const {fetchBinable:send}=await import('../client');
  const off=async()=>new Response(null,{status:429,headers:{'Retry-After':'90'}});
  await send(input,off);
  vi.setSystemTime(now+30000);
  const result=await send(input,async(_,init)=>{
    expect(new Headers(init?.headers).get('X-Bins-Cache-Only')).toBe('1');
    return new Response(null,{status:504});
  });
  expect(result.headers.get('Retry-After')).toBe('60');
});
