import {it,expect,vi} from 'vitest';
import {mapLookup} from '../uk-bin-day';

it('keeps cached results accessible and waits for Retry-After before new lookups',async()=>{
  const now=Date.parse('2026-12-19T08:00Z');
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const reply={uprn:'12345678',council:'W06000023',dates:[
    {date:'2026-12-21',type:{label:'Recycling and Food Waste'}}]};
  const get=vi.fn().mockResolvedValueOnce(Response.json(reply))
    .mockResolvedValueOnce(new Response('',{status:429,headers:{'Retry-After':'106'}}))
    .mockResolvedValueOnce(Response.json(reply));
  vi.stubGlobal('fetch',get);
  try{
    const cached=await mapLookup(reply.uprn,'ZZ1 1ZZ');
    expect(cached?.collections.length).toBeGreaterThan(0);
    const other=()=>mapLookup(reply.uprn,'ZZ2 1ZZ');
    await expect(other()).rejects.toMatchObject({until:now+106000});
    expect(await mapLookup(reply.uprn,'ZZ1 1ZZ')).toEqual(cached);
    vi.setSystemTime(now+105999);
    await expect(other()).rejects.toMatchObject({until:now+106000});
    expect(get).toHaveBeenCalledTimes(2);
    vi.setSystemTime(now+106000);
    expect(await other()).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(3);
  }finally{vi.useRealTimers();vi.unstubAllGlobals();}
});
