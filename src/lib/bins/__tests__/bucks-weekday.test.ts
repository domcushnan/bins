import {afterEach,beforeEach,it,vi,expect} from 'vitest';
import {northWeekday} from '../bucks-weekday';

const a={Refuse_Week:'WEEK 1',Recycling_Week:'WEEK 2',Food_Week:'WEEK 1&2',
  Food_Day:'Wednesday',Refuse_Day:'Wednesday',Recycling_Day:'Wednesday'};
const row={attributes:a};
const valid={features:[row]};
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

it('requires a single compatible household pattern',()=>{
  expect(northWeekday(valid)).toBe('Wednesday');
  for(const bad of [null,{}, {...valid,error:{}},{...valid,exceededTransferLimit:true},{features:[row,row]},
    ...[{Food_Day:'Monday'},{Refuse_Week:'WEEK 2'},{Food_Week:'WEEK 1'}].map(x=>({features:[{attributes:{...a,...x}}]}))])
    expect(northWeekday(bad)).toBeNull();
});

it('sends only one selected reference and reuses a match for an hour',async()=>{
  const {checkNorth}=await import('../bucks-weekday');
  const fetcher=vi.fn(async (_url:string,_opts:RequestInit)=>Response.json(valid));
  vi.stubGlobal('fetch',fetcher);
  expect(await checkNorth('12345 or 1')).toBeNull();
  expect(await checkNorth('12345')).toBe('Wednesday');
  expect(await checkNorth('12345')).toBe('Wednesday');
  expect(fetcher).toHaveBeenCalledTimes(1);
  const opts=fetcher.mock.calls[0][1];
  expect(opts).toMatchObject({method:'POST',credentials:'omit',referrerPolicy:'no-referrer'});
  expect(Object.fromEntries(opts.body as URLSearchParams)).toEqual({f:'json',where:'UPRN=12345',
    outFields:'Refuse_Week,Refuse_Day,Recycling_Week,Recycling_Day,Food_Week,Food_Day',
    returnGeometry:'false',resultRecordCount:'2'});
  vi.advanceTimersByTime(3600000);
  await checkNorth('12345');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('waits for Retry-After and stops on service refusal',async()=>{
  const {checkNorth}=await import('../bucks-weekday');
  const fn=vi.fn().mockResolvedValueOnce(new Response(null,{status:429,headers:{'Retry-After':'120'}}))
    .mockResolvedValueOnce(Response.json({error:{code:403}}));
  vi.stubGlobal('fetch',fn);
  await checkNorth('12345');
  vi.advanceTimersByTime(119000);
  await checkNorth('12345');
  expect(fn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000);
  await checkNorth('12345');
  vi.advanceTimersByTime(600000);
  await checkNorth('12345');
  expect(fn).toHaveBeenCalledTimes(2);
});
