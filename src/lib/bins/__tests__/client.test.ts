// Synthetic tests for the /bins page flow: unsupported councils, bad
// postcodes and empty schedules. fetch is faked; nothing leaves the process.
import { describe, expect, it, vi } from 'vitest';
import { calendarOutage, fetchSchedule, findAddresses, friendlyError } from '../client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('address step', () => {
  it('shows the unsupported message and never asks for a schedule', async () => {
    const fetchImpl = vi.fn(async () => json(200, { supported: false, council_name: 'Nowhere Council' }));
    const result = await findAddresses('ZZ1 1ZZ', fetchImpl);
    expect(result).toEqual({ kind: 'unsupported', councilName: 'Nowhere Council' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/bins/addresses');
  });

  it('tells an invalid postcode (400) apart from an unknown one (404)', async () => {
    const invalid = await findAddresses('NOPE', async () => json(400, { error: 'Invalid or missing postcode', code: 'invalid_postcode' }));
    const missing = await findAddresses('ZZ9 9ZZ', async () => json(404, { error: 'Postcode not found', code: 'postcode_not_found' }));
    expect(invalid.kind).toBe('error');
    expect(missing.kind).toBe('error');
    if (invalid.kind === 'error' && missing.kind === 'error') {
      expect(invalid.error.title).not.toBe(missing.error.title);
      expect(invalid.error.title).toMatch(/postcode/i);
      expect(missing.error.title).toMatch(/couldn.t find/i);
    }
  });

  it('reports a supported council with no addresses instead of an empty list', async () => {
    const result = await findAddresses('ZZ1 1ZZ', async () => json(200, { supported: true, gss_code: 'X1', council_name: 'Testshire', addresses: [] }));
    expect(result).toEqual({ kind: 'no-addresses', councilName: 'Testshire' });
  });
});

describe('schedule step', () => {
  const address = { uprn: '000000000001', display: '1 Test Street', postcode: 'ZZ1 1ZZ' };

  it('explains an empty schedule differently from a council failure', async () => {
    const empty = await fetchSchedule('X1', address, async () => json(404, { error: 'No collection data', code: 'empty_schedule' }));
    const failed = await fetchSchedule('X1', address, async () => json(502, { error: 'Failed', code: 'adapter_failed' }));
    expect(empty.kind).toBe('error');
    expect(failed.kind).toBe('error');
    if (empty.kind === 'error' && failed.kind === 'error') {
      expect(empty.error.title).toMatch(/no upcoming collections/i);
      expect(failed.error.title).toMatch(/didn.t answer/i);
    }
  });

  it('falls back to a generic message for unknown or missing codes', () => {
    expect(friendlyError(undefined).title).toBe('Something went wrong.');
    expect(friendlyError('surprise').title).toBe('Something went wrong.');
  });

  it('treats a network failure as a connection problem', async () => {
    const result = await fetchSchedule('X1', address, async () => { throw new TypeError('offline'); });
    expect(result).toMatchObject({ kind: 'error', error: { title: 'We couldn’t connect.' } });
  });
});

it('distinguishes a missing map match from temporary provider failure',()=>{
  expect(friendlyError('map_no_dates').detail).toContain('neighbour');
  expect(friendlyError('map_unavailable').detail).toContain('UK Bin Day');
});

it('does not send a numbered household to a non-existent map or a neighbouring address',async()=>{
  const request=vi.fn(async()=>json(404,{code:'map_no_dates'}));
  const result=await fetchSchedule('E07000216',{display:'1 Sample Street',postcode:'ZZ1 1ZZ',uprn:'pm-1234567'},request);
  expect(result.kind).toBe('error');
  if(result.kind==='error'){
    expect(result.error.title).toContain('home');
    expect(result.error.detail).toContain('don’t choose a neighbour');
  }
  expect(request).toHaveBeenCalledTimes(1);
});

it('helps residents choose a specific Havering address only after an empty lookup',async()=>{
  const address={display:'Example',uprn:'10000',postcode:'RM2 5QB'};
  const run=(code:string,error:string)=>fetchSchedule(code,address,async()=>json(404,{code:error}));
  expect(await run('E09000016','empty_schedule')).toMatchObject({kind:'error',error:{detail:expect.stringContaining('exact address')}});
  expect(await run('E09000016','adapter_failed')).toMatchObject({kind:'error',error:friendlyError('adapter_failed')});
  expect(await run('E09000017','empty_schedule')).toMatchObject({kind:'error',error:friendlyError('empty_schedule')});
});

it('distinguishes a link-only response from missing or rejected property data',()=>{
  expect(friendlyError('map_handoff').linkOnly).toBe(true);
  for(const code of ['map_no_dates','invalid_request','empty_schedule','map_unavailable','unknown']){
    expect(friendlyError(code).linkOnly).toBeUndefined();
  }
});

it('only offers missing-date alternatives when a calendar was not provided',()=>{
  expect(friendlyError('map_handoff').missingDates).toBe(true);
  expect(friendlyError('map_no_dates').missingDates).toBe(true);
  expect(friendlyError('map_unavailable').missingDates).toBeUndefined();
  expect(friendlyError('invalid_request').missingDates).toBeUndefined();
});

it('identifies a specific provider pause separately from outages',async()=>{
  const lookup=(status:number,code:string)=>fetchSchedule('W06000023',
    {uprn:'pm-12345678',postcode:'ZZ1 1ZZ',display:'Test'},
    async()=>Response.json({code},{status,headers:{'Retry-After':'345'}}));
  expect(await lookup(429,'map_unavailable')).toMatchObject({kind:'error',
    error:{paused:true,detail:'Lookups paused. Try again in 6 min or later.'}});
  for(const result of [await lookup(502,'map_unavailable'),await lookup(429,'rate_limit')])
    expect(result).not.toMatchObject({error:{paused:true}});
});

it('distinguishes a failed connection from a rejected or unmatched property',async()=>{
  const point={uprn:'pm-12345678',postcode:'SY22 6FG',display:'Selected property near SY22 6FG'};
  const lookup=(status:number,code?:string)=>fetchSchedule('W06000023',point,async()=>json(status,{code}));
  for(const status of [502,503,504]){
    expect(calendarOutage(status)).toBe(true);
    expect(await lookup(status)).toMatchObject({kind:'error',error:{connectionFailed:true}});
  }
  for(const status of [400,401,403,404,429])expect(calendarOutage(status)).toBe(false);
  expect(await lookup(502,'map_unavailable')).toMatchObject({error:{connectionFailed:true}});
  expect(await fetchSchedule('W06000023',point,async()=>{throw new TypeError('offline');}))
    .toMatchObject({error:{connectionFailed:true}});
  for(const result of [await lookup(404,'map_no_dates'),await lookup(400,'invalid_request'),
    await lookup(503,'database_error'),await lookup(403),await lookup(502,'not_synced')])
    expect(result).not.toMatchObject({error:{connectionFailed:true}});
});
