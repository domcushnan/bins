import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {POST} from '@/app/api/bins/saved-calendar/route';
import {readCalendar} from '../saved-calendar';
import {resetRateLimits} from '../rate-limit';

const code='E06000018',postcode='NG31AW',now=new Date('2026-12-18T12:00:00Z');
const council={id:code};
const property='p:test-house';
const listing={council,required_input:'property_id',candidates_source:'council',
  candidates:[{id:property,label:'Example home'}],unavailable_candidates:[{label:'No service'}]};
const schedule={council,property_id:property,address_match:'exact',evidence_granularity:'round',
  date_confidence:'published_calendar',date_completeness:'limited_horizon',retrieved_at:'2026-12-18T11:00:00Z',
  source_url:'https://example.org/collections',notes:['Check delays'],matched_address:'Private address',
  collections:[{name:'Example bin',dates:['2026-12-17','2026-12-22','2026-12-22','2026-12-32'],dates_complete:false,subscription_required:true}]};
const job={council,id:'99f12ec9-838d-421f-8de3-40e73262b38c',status:'queued'};
const call=vi.fn();
const req=(extra={})=>POST(new Request('https://example.org/api/bins/saved-calendar',{
  method:'POST',headers:{origin:'https://example.org','content-type':'application/json'},
  body:JSON.stringify({code,postcode,consent:true,...extra}),
}));
beforeEach(()=>{
  resetRateLimits();vi.useFakeTimers();vi.setSystemTime(now);
  vi.stubEnv('WHENISBINS_TOKEN','not-a-real-token');
  vi.stubEnv('NEXT_PUBLIC_BINS_SCHEDULE_COUNCILS',code);
  vi.stubGlobal('fetch',call.mockReset());
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.useRealTimers();});
async function choice(){
  call.mockResolvedValueOnce(Response.json(listing));
  const r=await req();
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const d=await r.json();
  expect(d.unavailable).toEqual(['No service']);
  expect(JSON.stringify(d)).not.toContain(property);
  return d.options[0].ticket;
}
it('requires both configuration switches, consent and an offered property',async()=>{
  expect((await req({consent:false})).status).toBe(400);
  expect((await req({property_id:property})).status).toBe(400);
  expect((await req({code:'E09000033'})).status).toBe(404);
  vi.stubEnv('WHENISBINS_TOKEN','');
  expect((await req()).status).toBe(404);
  expect(call).not.toHaveBeenCalled();
});
it('rejects altered, cross-postcode and expired tickets before contacting the service',async()=>{
  const ticket=await choice();
  for(const invalid of [{ticket:ticket+'aaaa'},{ticket,postcode:'NG31AX'}])
    expect((await req(invalid)).status).toBe(400);
  vi.advanceTimersByTime(901000);
  expect((await req({ticket})).status).toBe(400);
  expect(call).toHaveBeenCalledTimes(1);
});
it('reads the stored result first, keeps qualifications and omits private fields',async()=>{
  const ticket=await choice();
  call.mockResolvedValueOnce(Response.json(schedule));
  const data=await (await req({ticket})).json();
  expect(data.visits).toEqual([{date:'2026-12-22',label:'Example bin',partial:true,subscription:true}]);
  expect(data.notes).toContain('Check delays');
  expect(call.mock.calls.map(c=>c[1].method)).toEqual(['GET','GET']);
  expect(JSON.stringify(data)).not.toContain('Private address');
});
it('uses the same idempotency key on lost responses and respects polling delays',async()=>{
  const ticket=await choice();
  const missing=()=>Response.json({problem:'no_schedule'},{status:404});
  call.mockResolvedValueOnce(missing()).mockRejectedValueOnce(new Error('lost'))
    .mockResolvedValueOnce(missing()).mockResolvedValueOnce(Response.json(job,{headers:{'Retry-After':'12'}}))
    .mockResolvedValueOnce(Response.json({...job,status:'done',result:schedule}));
  expect((await req({ticket})).status).toBe(502);
  const waiting=await (await req({ticket})).json();
  expect(waiting.seconds).toBe(12);
  expect(call.mock.calls[2][1].headers['Idempotency-Key']).toBe(call.mock.calls[4][1].headers['Idempotency-Key']);
  expect((await (await req({ticket:waiting.ticket})).json()).kind).toBe('wait');
  expect(call).toHaveBeenCalledTimes(5);
  vi.advanceTimersByTime(12000);
  expect((await (await req({ticket:waiting.ticket})).json()).kind).toBe('calendar');
});
it('does not submit on refusal or an unrelated 404',async()=>{
  const ticket=await choice();
  for(const status of [403,404]){
    call.mockResolvedValueOnce(Response.json({problem:'not_found'},{status}));
    expect((await req({ticket})).status).toBe(502);
  }
  expect(call.mock.calls.every(c=>c[1].method==='GET')).toBe(true);
});
it('keeps street and property in the request body and rejects a street-only result',async()=>{
  call.mockResolvedValueOnce(Response.json({council,required_input:'street_and_property'}))
    .mockResolvedValueOnce(Response.json({...job,status:'done',result:{...schedule,address_match:'street'}}));
  const {streetTicket}=await (await req()).json();
  const d=await (await req({ticket:streetTicket,street:'Example Road',property:'15'})).json();
  expect(call.mock.calls[1][0]).toBe('https://whenisbins.com/v1/lookups');
  expect(JSON.parse(call.mock.calls[1][1].body)).toEqual({postcode:'NG3 1AW',street:'Example Road',property:'15'});
  expect(d.kind).toBe('error');
});
it('rejects neighbours, stale or mismatched calendars and unsafe source links',()=>{
  for(const override of [{property_id:'p:other'},{council:{id:'E09000033'}},{source_url:'javascript:alert(1)'},
    {provisional:true},{address_match:'postcode_representative'},{retrieved_at:'2026-04-01T12:00:00Z'}])
    expect(readCalendar({...schedule,...override},code,property,now).kind).toBe('error');
});
it('does not call the provider in stored-only mode or when a cooldown applies',async()=>{
  vi.stubEnv('BINS_STORED_POSTCODES',code+'/'+postcode);
  expect((await req()).status).toBe(404);
  vi.stubEnv('BINS_STORED_POSTCODES','');
  call.mockResolvedValueOnce(new Response(null,{status:429,headers:{'Retry-After':'90'}}));
  expect((await req()).headers.get('retry-after')).toBe('90');
  vi.advanceTimersByTime(5000);
  expect((await req()).headers.get('retry-after')).toBe('85');
  expect(call).toHaveBeenCalledTimes(1);
});
