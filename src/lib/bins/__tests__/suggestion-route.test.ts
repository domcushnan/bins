import {NextRequest} from 'next/server';
import {nuneatonStreet} from '../nuneaton-streets';
import {expect,it,vi,beforeEach,afterEach} from 'vitest';
import {POST} from '@/app/api/bins/addresses/route';
import {findAddresses} from '../client';

const state=vi.hoisted(()=>({stored:false,db:vi.fn(),read:vi.fn(async()=>null)}));
vi.mock('../db',()=>({binsDb:{from:state.db}}));
vi.mock('../stored-only',()=>({storedOnly:()=>state.stored}));
vi.mock('../stored-reader',()=>({readSnapshot:state.read}));
vi.mock('../postcodes',()=>({lookupPostcode:async(pc:string)=>({status:'found',
  match:{postcode:pc,gss_code:'E07000219',council_name:'Nuneaton and Bedworth'}})}));

beforeEach(()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-19T10:00:00Z'));
  vi.clearAllMocks();
  state.stored=false;
  state.db.mockImplementation(()=>{throw new Error('directory reached');});
});
afterEach(()=>{vi.useRealTimers();});
const lookup=(body:object)=>POST(new NextRequest('https://example.org/api/bins/addresses',{
  method:'POST',body:JSON.stringify({postcode:'CV10 9EQ',propertyMap:true,...body}),
}));

it('returns bundled choices before directory access only for the interactive preference',async()=>{
  const result=await findAddresses('CV10 9EQ',async(_,init)=>lookup(JSON.parse(String(init?.body))),undefined,undefined,true,true);
  expect(result.kind).toBe('addresses');
  expect(result.kind==='addresses' && result.suggestions?.length).toBe(37);
  expect(state.db).not.toHaveBeenCalled();
  expect(state.read).not.toHaveBeenCalled();
});
it('keeps explicit alternative, list-only and unmatched lookups on the original path',async()=>{
  for(const body of [{},{preferSuggestions:true,propertyMap:false},{preferSuggestions:true,postcode:'CV10 8DX'}])
    await expect(lookup(body)).rejects.toThrow('directory reached');
});
it('never substitutes suggestions for a configured stored-only postcode',async()=>{
  state.stored=true;
  const res=await lookup({preferSuggestions:true});
  expect(res.status).toBe(404);
  expect(state.read).toHaveBeenCalledOnce();
  expect(await res.json()).not.toHaveProperty('suggestions');
});

it('preserves reviewed council street calendars ahead of the provider',async()=>{
  const data=await (await lookup({postcode:'CV10 8DD',preferSuggestions:true})).json();
  expect(nuneatonStreet(data.postcode??'CV10 8DD',data.suggestions,data.addresses)?.name).toBe('Monday B');
  expect(state.db).not.toHaveBeenCalled();
});
