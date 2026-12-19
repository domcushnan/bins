import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
import {POST as addresses} from '@/app/api/bins/addresses/route';
import {POST as schedule} from '@/app/api/bins/schedule/route';
import {localCalendar} from '../local-calendars';
import {collectionLabel} from '../collection-label';
import {nextStep} from '../steps';

const state=vi.hoisted(()=>({db:vi.fn(),stored:false,code:'E08000030'}));
vi.mock('../db',()=>({binsDb:{from:state.db}}));
vi.mock('../stored-only',()=>({storedOnly:()=>state.stored}));
vi.mock('../stored-reader',()=>({readSnapshot:async()=>null}));
vi.mock('../postcodes',()=>({lookupPostcode:async()=>({status:'found',match:{
  postcode:'ZZ1 1ZZ',gss_code:state.code,council_name:'Test',
}})}));
const request=(extra:object={})=>new NextRequest('https://example.org/',{method:'POST',
  body:JSON.stringify({postcode:'zz11zz',gss_code:state.code,propertyMap:true,
    uprn:'wal26-ZZ11ZZ-2026-12-19',address:'Ignore this',...extra})});
beforeEach(()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-19T09:00Z'));
  state.stored=false;
  state.code='E08000030';
  state.db.mockImplementation(()=>{throw new Error('directory reached');});
});
afterEach(()=>{vi.useRealTimers();vi.clearAllMocks();});

it.each([['E08000030',2],['E07000145',8],['E06000017',30],['E09000010',15]] as const)(
  'keeps all %s choices available without directory reads',async(code,count)=>{
    state.code=code;
    const {addresses:options}=await (await addresses(request())).json();
    expect(options).toHaveLength(count);
    for(const option of options){
      const response=await schedule(request({uprn:option.uprn}));
      const result=await response.json();
      expect(response.status).toBe(200);
      expect(result.address).toBe(option.display);
      expect(result.collections.length).toBeGreaterThan(0);
      if(code==='E09000010')expect(result.collections.some((c:{bin_type:string})=>c.bin_type==='food')).toBe(true);
      expect(result.collections.filter((c:{bin_type:string})=>c.bin_type!=='food' || code==='E09000010')
        .every((c:{standardContainers:unknown[]})=>c.standardContainers.length===1)).toBe(true);
    }
    expect(state.db).not.toHaveBeenCalled();
  });

it('requires confirmation and only permits extra bags on the specified Walsall visit',async()=>{
  const rows=localCalendar(state.code)!('ZZ1 1ZZ',new Date());
  const labels=rows.flatMap(o=>o.collections.map(c=>[c.date,collectionLabel(state.code,c)]));
  expect(labels.filter(([,label])=>label.includes('extra'))).toEqual([
    ['2027-01-08','Grey rubbish bin · Up to 2 extra rubbish bags'],
    ['2027-01-02','Grey rubbish bin · 1 extra rubbish bag allowed'],
  ]);
  vi.setSystemTime(new Date('2027-01-10T10:00Z'));
  const choices=(await (await addresses(request())).json()).addresses;
  expect(choices).toHaveLength(1);
  expect(nextStep(state.code,choices).kind).toBe('choose');
  expect((await schedule(request())).status).toBe(400);
});
it('rejects wrong districts and cross-postcode selections and honours stored-only rules',async()=>{
  expect((await schedule(request({uprn:'wal26-ZZ12ZZ-2026-12-19'}))).status).toBe(400);
  expect((await schedule(request({gss_code:'E07000145',uprn:'gy26-ZZ11ZZ-Friday-black'}))).status).toBe(400);
  state.stored=true;
  expect((await addresses(request())).status).toBe(404);
  expect((await schedule(request())).status).toBe(404);
  expect(state.db).not.toHaveBeenCalled();
});
it('retains directory lookup for non-interactive, unrelated and expired options',async()=>{
  expect(localCalendar('constructor')).toBeUndefined();
  expect(localCalendar('E08000030','gy26-test')).toBeUndefined();
  await expect(addresses(request({propertyMap:false}))).rejects.toThrow('directory reached');
  vi.setSystemTime(new Date('2027-04-01T09:00Z'));
  await expect(addresses(request())).rejects.toThrow('directory reached');
  expect((await schedule(request())).status).toBe(400);
});

it('keeps the checked Enfield property distinct from resident-selected calendars',()=>{
  const calendar=localCalendar('E09000010')!;
  const rows=calendar('EN1 3RA',new Date());
  expect(rows).toHaveLength(16);
  const id=rows[0].choice.uprn;
  expect(id.startsWith('en26-home-')).toBe(true);
  expect(rows[0].collections.find(c=>c.bin_type==='general')).toMatchObject({date:'2026-12-31',usualDate:'2026-12-30',dateSource:'holiday'});
  expect(calendar('N14 6QH',new Date()).some(o=>o.choice.uprn===id)).toBe(false);
  expect(calendar('EN1 3RA',new Date('2027-01-10T10:00Z'))).toHaveLength(0);
});
